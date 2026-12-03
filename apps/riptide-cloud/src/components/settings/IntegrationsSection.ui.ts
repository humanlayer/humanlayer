import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Separator } from '@humanlayer/ui/components/separator.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Data, Effect, Schema, Stream } from 'effect'
import { CircleAlert, CircleCheckBig, ExternalLink, Link2 } from 'lucide'
import { toast } from 'sonner'

import { apiQueryStream, mutate, queryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { readRouter, searchParamStream } from '@/effect-ui/router.ui'
import { initialIntegrationCapabilities, integrationCapabilitiesStream } from '@/hooks/useIntegrationCapabilities.ui'
import { type CapabilitiesState, isIntegrationAvailable, isIntegrationNotSetUp } from '@/lib/integration-capabilities'

import { EmailIntegrationCard } from './EmailIntegrationCard.ui'
import { GitHubConnectionRow } from './GitHubConnectionRow.ui'
import { GitHubIntegrationCard, GitHubIntegrationCardProps } from './GitHubIntegrationCard.ui'
import { IntegrationUnavailableNotice } from './IntegrationUnavailableNotice.ui'
import { SlackIntegrationCard } from './SlackIntegrationCard.ui'

const JIRA_INTEGRATION_DOCS_URL = 'https://docs.humanlayer.com/guide/jira-integration'
const LINEAR_INTEGRATION_DOCS_URL = 'https://docs.humanlayer.com/guide/linear-integration'

type GitHubOutputs = RiptideApiOutputs['integrations']['github']
type OrgSettings = RiptideApiOutputs['auth']['admin']['organizations']['settings']['get']
type JiraStatus = RiptideApiOutputs['integrations']['jira']['getStatus']
type LinearStatus = RiptideApiOutputs['integrations']['linear']['getStatus']
type GitHubConnectionsResult = GitHubOutputs['listConnections']
type GitHubRepositoriesResult = GitHubOutputs['listRepositories']
type GitHubConnectionData = GitHubConnectionsResult['connections'][number]

// A call straight on the API client, keeping the rejection as it came (the callers test `error instanceof Error`).
class ApiCallError extends Data.TaggedError('ApiCallError')<{ readonly rejection: unknown }> {}

const callApi = <A>(run: () => Promise<A>) =>
	Effect.tryPromise({ try: run, catch: (rejection: unknown) => new ApiCallError({ rejection }) })

const errorMessage = ({ rejection }: ApiCallError, fallback: string) =>
	rejection instanceof Error ? rejection.message : fallback

// `void query.refetch()`: not awaited.
const refetchKey = (key: () => ReadonlyArray<unknown>) =>
	Effect.sync(() => {
		void readQueryClient().refetchQueries({ queryKey: key() })
	})

const GITHUB_CONNECTIONS_KEY = ['settings', 'integrations', 'github', 'connections'] as const

// ---------------------------------------------------------------------------------------------------------------------
// IntegrationStatusBadge
// ---------------------------------------------------------------------------------------------------------------------

const IntegrationStatusBadgeMessage = UiSchema.TaggedEnum({
	EnteredBadge: {},
	LeftBadge: {},
	ClickedDisconnect: {},
})

const IntegrationStatusBadgeEvents = UiSchema.TaggedEnum({
	Disconnected: {},
})

// The connected badge that turns into a "Disconnect?" button while hovered.
// `IntegrationStatusBadge(h, { props: { isPending }, onEmit: { Disconnected: () => msg } })`.
export const IntegrationStatusBadge = Html.component({
	name: 'IntegrationStatusBadge',
	props: Schema.Struct({ isPending: Schema.Boolean }),
	model: Schema.Struct({ hovered: Schema.Boolean }),
	message: IntegrationStatusBadgeMessage,
	events: IntegrationStatusBadgeEvents,
}).make({
	init: () => ({ hovered: false }),
	update: {
		EnteredBadge: ($) => $.evolve({ hovered: true }),
		LeftBadge: ($) => $.evolve({ hovered: false }),
		ClickedDisconnect: ($) => $.emit(IntegrationStatusBadgeEvents.Disconnected()),
	},
	view: (h, model) =>
		h.props.isPending
			? Badge(h, { variant: 'secondary', class: 'gap-1' }).children('Disconnecting...')
			: h.div
					.on('mouseenter', IntegrationStatusBadgeMessage.EnteredBadge())
					.on('mouseleave', IntegrationStatusBadgeMessage.LeftBadge())
					.children(
						model.hovered
							? Badge(h, { variant: 'destructive', class: 'gap-1 cursor-pointer' })
									.on('click', IntegrationStatusBadgeMessage.ClickedDisconnect())
									.children('Disconnect?')
							: Badge(h, { variant: 'default', class: 'gap-1' }).children(
									Icon(h, 'CircleCheckBig', CircleCheckBig, { class: 'h-3 w-3' }),
									'Connected',
								),
					),
})

// ---------------------------------------------------------------------------------------------------------------------
// WiredGitHubConnectionRow
// ---------------------------------------------------------------------------------------------------------------------

const WiredGitHubConnectionRowMessage = UiSchema.TaggedEnum({
	ChangedRepositories: { result: opaque<QueryObserverResult<GitHubRepositoriesResult>>() },
	OpenedRepositories: {},
	RequestedRefresh: {},
	RequestedDisconnect: {},
	RequestedRepair: {},
	SettledRefresh: { succeeded: Schema.Boolean },
	SettledDisconnect: { succeeded: Schema.Boolean },
	SettledRepair: {},
})

type RowMessage = typeof WiredGitHubConnectionRowMessage.Type

const WiredGitHubConnectionRowEvents = UiSchema.TaggedEnum({
	ConnectionsChanged: {},
})

const repositoriesKey = (connectionId: string) =>
	['settings', 'integrations', 'github', 'repositories', connectionId] as const

const RefreshConnection = Command.make(
	'cloud/settings/RefreshGitHubConnection',
	{ args: { connectionId: Schema.String, detailsRequested: Schema.Boolean } },
	({ connectionId, detailsRequested }) =>
		callApi(() => readApi().client.integrations.github.refreshConnection({ connectionId })).pipe(
			Effect.tap(() =>
				Effect.sync(() => {
					toast.success('GitHub connection refreshed')
					if (detailsRequested) {
						void readQueryClient().refetchQueries({ queryKey: repositoriesKey(connectionId) })
					}
				}),
			),
			Effect.tapError((error) =>
				Effect.sync(() => {
					Sentry.captureException(error.rejection, { tags: { action: 'refresh_github_connection' } })
					toast.error(errorMessage(error, 'Failed to refresh GitHub connection'))
				}),
			),
			Effect.match({
				onSuccess: (): RowMessage => WiredGitHubConnectionRowMessage.SettledRefresh({ succeeded: true }),
				onFailure: (): RowMessage => WiredGitHubConnectionRowMessage.SettledRefresh({ succeeded: false }),
			}),
		),
)

const DISCONNECT_INCOMPLETE = 'Disconnect did not complete. Local access is preserved — try again.'

const DisconnectConnection = Command.make(
	'cloud/settings/DisconnectGitHubConnection',
	{ args: { connectionId: Schema.String } },
	({ connectionId }) =>
		callApi(() => readApi().client.integrations.github.disconnect({ connectionId })).pipe(
			Effect.tap(({ success }) =>
				Effect.sync(() => {
					if (success) {
						toast.success('GitHub installation disconnected')
					} else {
						toast.error(DISCONNECT_INCOMPLETE)
					}
				}),
			),
			Effect.tapError((error) =>
				Effect.sync(() => {
					Sentry.captureException(error.rejection, { tags: { action: 'disconnect_github_connection' } })
					toast.error(DISCONNECT_INCOMPLETE)
				}),
			),
			Effect.match({
				onSuccess: ({ success }): RowMessage =>
					WiredGitHubConnectionRowMessage.SettledDisconnect({ succeeded: success }),
				onFailure: (): RowMessage => WiredGitHubConnectionRowMessage.SettledDisconnect({ succeeded: false }),
			}),
		),
)

const RepairConnection = Command.make(
	'cloud/settings/RepairGitHubConnection',
	{ args: { connectionId: Schema.String } },
	({ connectionId }) =>
		callApi(() => readApi().client.integrations.github.createInstallUrl({ connectionId })).pipe(
			Effect.tap(({ url }) =>
				Effect.sync(() => {
					window.location.assign(url)
				}),
			),
			Effect.tapError((error) =>
				Effect.sync(() => {
					Sentry.captureException(error.rejection, { tags: { action: 'repair_github_connection' } })
					toast.error(errorMessage(error, 'Failed to start GitHub reconnect'))
				}),
			),
			Effect.match({
				onSuccess: (): RowMessage => WiredGitHubConnectionRowMessage.SettledRepair(),
				onFailure: (): RowMessage => WiredGitHubConnectionRowMessage.SettledRepair(),
			}),
		),
)

// Wired leaf for one installation. Owns that connection's lazy repository query and its refresh, disconnect, and
// reconnect mutations. Each row is independent: its query and mutations key on the connection UUID, and its open
// repository details survive a sibling row's mutation because the row keeps its own state across the connection-list
// refetch (rows are keyed by connection id).
// `WiredGitHubConnectionRow(h, { key: connection.id, props: { connection }, onEmit: { ConnectionsChanged: () => msg } })`.
export const WiredGitHubConnectionRow = Html.component({
	name: 'WiredGitHubConnectionRow',
	props: Schema.Struct({ connection: opaque<GitHubConnectionData>() }),
	model: Schema.Struct({
		detailsRequested: Schema.Boolean,
		// `useQuery(repositories)`: null until the observer has reported.
		repositories: Schema.NullOr(opaque<QueryObserverResult<GitHubRepositoriesResult>>()),
		refreshPending: Schema.Boolean,
		disconnectPending: Schema.Boolean,
		disconnectFailed: Schema.Boolean,
		repairPending: Schema.Boolean,
	}),
	message: WiredGitHubConnectionRowMessage,
	events: WiredGitHubConnectionRowEvents,
}).make({
	init: () => ({
		detailsRequested: false,
		repositories: null,
		refreshPending: false,
		disconnectPending: false,
		disconnectFailed: false,
		repairPending: false,
	}),
	update: {
		ChangedRepositories: ($, { result }) => $.evolve({ repositories: result }),
		OpenedRepositories: ($) => $.evolve({ detailsRequested: true }),
		RequestedRefresh: ($) =>
			$.evolve({ refreshPending: true }).run(
				RefreshConnection.make({
					connectionId: $.props.connection.id,
					detailsRequested: $.model.detailsRequested,
				}),
			),
		RequestedDisconnect: ($) =>
			$.evolve({ disconnectPending: true, disconnectFailed: false }).run(
				DisconnectConnection.make({ connectionId: $.props.connection.id }),
			),
		RequestedRepair: ($) =>
			$.evolve({ repairPending: true }).run(RepairConnection.make({ connectionId: $.props.connection.id })),
		SettledRefresh: ($, { succeeded }) => {
			const next = $.evolve({ refreshPending: false })
			return succeeded ? next.emit(WiredGitHubConnectionRowEvents.ConnectionsChanged()) : next
		},
		SettledDisconnect: ($, { succeeded }) => {
			const next = $.evolve({ disconnectPending: false, disconnectFailed: !succeeded })
			return succeeded ? next.emit(WiredGitHubConnectionRowEvents.ConnectionsChanged()) : next
		},
		SettledRepair: ($) => $.evolve({ repairPending: false }),
	},
	subscriptions: ({ model, props }) =>
		model.detailsRequested
			? [
					Subscription.make('repositories', [props.connection.id], ([connectionId]) =>
						queryStream({
							queryKey: repositoriesKey(connectionId),
							queryFn: () => readApi().client.integrations.github.listRepositories({ connectionId }),
						}).pipe(
							Stream.map((result) => WiredGitHubConnectionRowMessage.ChangedRepositories({ result })),
						),
					),
				]
			: [],
	view: (h, model) => {
		const msg = WiredGitHubConnectionRowMessage
		const { connection } = h.props
		// `enabled: detailsRequested`: the observer's first report is still to come, which a loading query is.
		const repositoriesLoading =
			model.detailsRequested && (model.repositories === null || model.repositories.isLoading)

		return GitHubConnectionRow(h, {
			props: {
				connection,
				repositories: model.repositories?.data?.repositories,
				repositoriesLoading,
				repositoriesError: model.repositories?.isError ?? false,
				refreshPending: model.refreshPending,
				disconnectPending: model.disconnectPending,
				disconnectError: model.disconnectFailed,
				repairPending: model.repairPending,
			},
			onEmit: {
				OpenedRepositories: () => msg.OpenedRepositories(),
				Refreshed: () => msg.RequestedRefresh(),
				Disconnected: () => msg.RequestedDisconnect(),
				Repaired: () => msg.RequestedRepair(),
			},
		})
	},
})

// ---------------------------------------------------------------------------------------------------------------------
// WiredGitHubIntegrationCard
// ---------------------------------------------------------------------------------------------------------------------

export const WiredGitHubIntegrationCardProps = Schema.Struct({
	callbackResult: GitHubIntegrationCardProps.fields.callbackResult,
	pollIntervalMs: Schema.optional(Schema.Number),
})

const WiredGitHubIntegrationCardMessage = UiSchema.TaggedEnum({
	ChangedConnections: { result: opaque<QueryObserverResult<GitHubConnectionsResult>>() },
	ChangedEnabled: { enabled: Schema.Boolean },
	ContinuedInstall: {},
	CopiedInstallLink: {},
	RefetchConnections: {},
	SettledInstall: {},
})

type CardMessage = typeof WiredGitHubIntegrationCardMessage.Type

// The enable switch is the parent's: it owns the organization-settings mutation (which also disables the Jira and Linear
// switches while it is pending) and refetches the connections when it succeeds.
export const WiredGitHubIntegrationCardEvents = UiSchema.TaggedEnum({
	ChangedEnabled: { enabled: Schema.Boolean },
})

const reportInstallUrlFailure = (error: ApiCallError) =>
	Effect.sync(() => {
		Sentry.captureException(error.rejection, { tags: { action: 'create_github_install_url' } })
		toast.error(errorMessage(error, 'Failed to create GitHub install link'))
	})

const ContinueGitHubInstall = Command.make('cloud/settings/ContinueGitHubInstall', {}, () =>
	callApi(() => readApi().client.integrations.github.createInstallUrl({})).pipe(
		Effect.tapError(reportInstallUrlFailure),
		Effect.tap(({ url }) =>
			Effect.sync(() => {
				window.location.assign(url)
			}),
		),
		Effect.match({
			onSuccess: (): CardMessage => WiredGitHubIntegrationCardMessage.SettledInstall(),
			onFailure: (): CardMessage => WiredGitHubIntegrationCardMessage.SettledInstall(),
		}),
	),
)

const CopyGitHubInstallLink = Command.make('cloud/settings/CopyGitHubInstallLink', {}, () =>
	callApi(() => readApi().client.integrations.github.createInstallUrl({})).pipe(
		Effect.tapError(reportInstallUrlFailure),
		Effect.tap(({ url }) =>
			Effect.tryPromise(async () => {
				await navigator.clipboard.writeText(url)
				toast.success('GitHub install link copied')
			}),
		),
		Effect.ignore,
		Effect.as<CardMessage | typeof Component.noop>(WiredGitHubIntegrationCardMessage.SettledInstall()),
	),
)

const RefetchGitHubConnections = Command.make(
	'cloud/settings/RefetchGitHubConnections',
	{ args: { callbackKey: Schema.String } },
	({ callbackKey }) => refetchKey(() => [...GITHUB_CONNECTIONS_KEY, callbackKey]).pipe(Effect.as(Component.noop)),
)

// `WiredGitHubIntegrationCard(h, { props: { callbackResult?, pollIntervalMs? }, onEmit: { ChangedEnabled: ({ enabled }) => msg } })`.
export const WiredGitHubIntegrationCard = Html.component({
	name: 'WiredGitHubIntegrationCard',
	props: WiredGitHubIntegrationCardProps,
	model: Schema.Struct({
		// `useQuery(connections)`: null until the observer has reported, as the hook's first render was loading.
		connections: Schema.NullOr(opaque<QueryObserverResult<GitHubConnectionsResult>>()),
		installLinkPending: Schema.Boolean,
	}),
	message: WiredGitHubIntegrationCardMessage,
	events: WiredGitHubIntegrationCardEvents,
}).make({
	init: () => ({ connections: null, installLinkPending: false }),
	update: {
		ChangedConnections: ($, { result }) => $.evolve({ connections: result }),
		ChangedEnabled: ($, { enabled }) => $.emit(WiredGitHubIntegrationCardEvents.ChangedEnabled({ enabled })),
		ContinuedInstall: ($) => $.evolve({ installLinkPending: true }).run(ContinueGitHubInstall.make({})),
		CopiedInstallLink: ($) => $.evolve({ installLinkPending: true }).run(CopyGitHubInstallLink.make({})),
		RefetchConnections: ($) =>
			$.run(RefetchGitHubConnections.make({ callbackKey: $.props.callbackResult ?? 'none' })),
		SettledInstall: ($) => $.evolve({ installLinkPending: false }),
	},
	subscriptions: ({ props }) => [
		// callbackResult participates in the key so a completed handoff (?github=connected) refetches immediately; the
		// interval keeps polling for out-of-band GitHub changes.
		Subscription.make(
			'connections',
			[props.callbackResult ?? 'none', props.pollIntervalMs ?? 10_000],
			([callbackKey, pollIntervalMs]) =>
				queryStream({
					queryKey: [...GITHUB_CONNECTIONS_KEY, callbackKey],
					queryFn: () => readApi().client.integrations.github.listConnections({}),
					refetchInterval: pollIntervalMs,
				}).pipe(Stream.map((result) => WiredGitHubIntegrationCardMessage.ChangedConnections({ result }))),
		),
	],
	view: (h, model) => {
		const msg = WiredGitHubIntegrationCardMessage
		const connections = model.connections?.data?.connections ?? []

		return GitHubIntegrationCard(h, {
			props: {
				connected: connections.length > 0,
				enabled: model.connections?.data?.enabled ?? false,
				loading: model.connections === null || model.connections.isLoading,
				installLinkPending: model.installLinkPending,
				callbackResult: h.props.callbackResult,
			},
			onEmit: {
				ContinuedInstall: () => msg.ContinuedInstall(),
				CopiedInstallLink: () => msg.CopiedInstallLink(),
				ChangedEnabled: ({ enabled }) => msg.ChangedEnabled({ enabled }),
			},
			slots: {
				children: connections.map((connection) =>
					WiredGitHubConnectionRow(h, {
						key: connection.id,
						props: { connection },
						onEmit: { ConnectionsChanged: () => msg.RefetchConnections() },
					}),
				),
			},
		})
	},
})

// ---------------------------------------------------------------------------------------------------------------------
// IntegrationsSection
// ---------------------------------------------------------------------------------------------------------------------

const GitHubSearch = Schema.NullOr(Schema.Literals(['connected', 'unclaimed']))
const GitHubErrorSearch = Schema.NullOr(Schema.Literals(['invalid_link', 'conflict', 'unavailable']))

const readGitHubSearch = (value: unknown): typeof GitHubSearch.Type =>
	value === 'connected' || value === 'unclaimed' ? value : null

const readGitHubErrorSearch = (value: unknown): typeof GitHubErrorSearch.Type =>
	value === 'invalid_link' || value === 'conflict' || value === 'unavailable' ? value : null

const OrgSettingsVariables = Schema.Struct({
	githubIntegrationEnabled: Schema.optional(Schema.Boolean),
	jiraIntegrationEnabled: Schema.optional(Schema.Boolean),
	linearIntegrationEnabled: Schema.optional(Schema.Boolean),
})

const IntegrationProvider = Schema.Literals(['jira', 'linear'])

const IntegrationsSectionMessage = UiSchema.TaggedEnum({
	ChangedCapabilities: { capabilities: opaque<CapabilitiesState>() },
	ChangedOrgSettings: { settings: opaque<QueryObserverResult<OrgSettings>>() },
	ChangedJiraStatus: { status: opaque<QueryObserverResult<JiraStatus>>() },
	ChangedLinearStatus: { status: opaque<QueryObserverResult<LinearStatus>>() },
	ChangedGitHubSearch: { github: GitHubSearch },
	ChangedGitHubErrorSearch: { githubError: GitHubErrorSearch },
	RequestedDisconnect: { provider: IntegrationProvider },
	RequestedOrgSettingsUpdate: { variables: OrgSettingsVariables },
	RequestedConnect: { provider: IntegrationProvider },
	SettledDisconnect: { provider: IntegrationProvider },
	SettledOrgSettingsUpdate: {},
})

type Message = typeof IntegrationsSectionMessage.Type

const refetchOrgSettings = refetchKey(() =>
	readApi().queryClient.auth.admin.organizations.settings.get.queryKey({ input: {} }),
)

const DisconnectJira = Command.make('cloud/settings/DisconnectJira', {}, () =>
	Effect.suspend(() => mutate(readApi().queryClient.integrations.jira.disconnect.mutationOptions(), {})).pipe(
		Effect.tap(() =>
			Effect.sync(() => toast.success('Jira disconnected')).pipe(
				Effect.andThen(
					refetchKey(() => readApi().queryClient.integrations.jira.getStatus.queryKey({ input: {} })),
				),
				Effect.andThen(refetchOrgSettings),
			),
		),
		Effect.tapError((error) =>
			Effect.sync(() => {
				Sentry.captureException(error instanceof Error ? error : new Error('Failed to disconnect Jira'), {
					tags: { action: 'disconnect_jira' },
				})
				toast.error(error.message || 'Failed to disconnect Jira')
			}),
		),
		Effect.match({
			onSuccess: (): Message => IntegrationsSectionMessage.SettledDisconnect({ provider: 'jira' }),
			onFailure: (): Message => IntegrationsSectionMessage.SettledDisconnect({ provider: 'jira' }),
		}),
	),
)

const DisconnectLinear = Command.make('cloud/settings/DisconnectLinear', {}, () =>
	Effect.suspend(() => mutate(readApi().queryClient.integrations.linear.disconnect.mutationOptions(), {})).pipe(
		Effect.tap(() =>
			Effect.sync(() => toast.success('Linear disconnected')).pipe(
				Effect.andThen(
					refetchKey(() => readApi().queryClient.integrations.linear.getStatus.queryKey({ input: {} })),
				),
				Effect.andThen(refetchOrgSettings),
			),
		),
		Effect.tapError((error) =>
			Effect.sync(() => {
				Sentry.captureException(error instanceof Error ? error : new Error('Failed to disconnect Linear'), {
					tags: { action: 'disconnect_linear' },
				})
				toast.error(error.message || 'Failed to disconnect Linear')
			}),
		),
		Effect.match({
			onSuccess: (): Message => IntegrationsSectionMessage.SettledDisconnect({ provider: 'linear' }),
			onFailure: (): Message => IntegrationsSectionMessage.SettledDisconnect({ provider: 'linear' }),
		}),
	),
)

const UpdateOrgSettings = Command.make(
	'cloud/settings/UpdateIntegrationOrgSettings',
	{ args: OrgSettingsVariables.fields },
	(variables) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.auth.admin.organizations.settings.set.mutationOptions(), variables),
		).pipe(
			Effect.tap(() =>
				Effect.sync(() => toast.success('Feature settings updated')).pipe(Effect.andThen(refetchOrgSettings)),
			),
			// The GitHub switch's own `onSuccess`: the card's connections carry the enabled flag.
			Effect.tap(() =>
				variables.githubIntegrationEnabled === undefined
					? Effect.void
					: refetchKey(() => GITHUB_CONNECTIONS_KEY),
			),
			Effect.tapError((error) =>
				Effect.sync(() => {
					Sentry.captureException(
						error instanceof Error ? error : new Error('Failed to update feature settings'),
						{ tags: { action: 'update_org_settings' } },
					)
					toast.error(error.message || 'Failed to update feature settings')
				}),
			),
			Effect.match({
				onSuccess: (): Message => IntegrationsSectionMessage.SettledOrgSettingsUpdate(),
				onFailure: (): Message => IntegrationsSectionMessage.SettledOrgSettingsUpdate(),
			}),
		),
)

// The connect / reconnect buttons: ask for an install URL and leave for it.
const StartInstall = Command.make(
	'cloud/settings/StartIntegrationInstall',
	{ args: { provider: IntegrationProvider } },
	({ provider }) =>
		Effect.tryPromise(async () => {
			const { integrations } = readApi().client
			const { url } =
				provider === 'jira'
					? await integrations.jira.createInstallUrl({ client: 'cloud' })
					: await integrations.linear.createInstallUrl({ client: 'cloud' })
			window.location.href = url
		}).pipe(
			Effect.tapError((error) => Effect.logError(`Failed to start ${provider} install:`, error)),
			Effect.ignore,
			Effect.as(Component.noop),
		),
)

interface ProviderBlock<Msg> {
	readonly key: string
	readonly label: string
	readonly docsUrl: string
	readonly description: string
	readonly enableLabel: string
	readonly enableDescription: string
	readonly connected: boolean
	readonly needsReauth: boolean
	readonly enabled: boolean
	readonly switchDisabled: boolean
	readonly disconnectPending: boolean
	// The Jira block shows the connected site.
	readonly siteUrl?: { readonly value: string | null | undefined } | undefined
	readonly onDisconnect: Msg
	readonly onToggle: (checked: boolean) => Msg
	readonly onInstall: Msg
}

// The Jira and Linear blocks differ only in their copy and Jira's site row.
const providerBlock = <Msg>(h: Html.H<Msg>, input: ProviderBlock<Msg>) =>
	h.div.class('space-y-3').children(
		h.div.class('flex items-center justify-between gap-3').children(
			h.div.class('flex items-center gap-2').children(
				Label(h, { class: 'text-sm font-medium' }).children(input.label),
				input.connected && !input.needsReauth
					? IntegrationStatusBadge(h, {
							key: `${input.key}-status-badge`,
							props: { isPending: input.disconnectPending },
							onEmit: { Disconnected: () => input.onDisconnect },
						})
					: undefined,
				input.needsReauth
					? Badge(h, { variant: 'destructive', class: 'gap-1' }).children(
							Icon(h, 'CircleAlert', CircleAlert, { class: 'h-3 w-3' }),
							'Needs Reconnection',
						)
					: undefined,
			),
			Button(h, {
				variant: 'link',
				class: 'h-auto p-0 text-sm',
				element: h.a.attrs({ href: input.docsUrl, target: '_blank', rel: 'noreferrer' }),
			}).children('Setup guide', Icon(h, 'ExternalLink', ExternalLink, { class: 'ml-1 h-3.5 w-3.5' })),
		),
		h.p.class('text-sm text-muted-foreground').children(input.description),
		input.connected
			? h.div.class('space-y-3').children(
					h.div.class('flex items-center justify-between gap-4').children(
						h.div
							.class('space-y-1')
							.children(
								Label(h, { class: 'text-sm' }).children(input.enableLabel),
								h.p.class('text-sm text-muted-foreground').children(input.enableDescription),
							),
						Switch(h, {
							checked: input.enabled,
							onCheckedChange: input.onToggle,
							disabled: input.switchDisabled,
						}),
					),
					input.siteUrl === undefined
						? undefined
						: h.div
								.class('flex items-center gap-2 text-sm text-muted-foreground')
								.children(
									Icon(h, 'Link2', Link2, { class: 'h-4 w-4' }),
									h.span.children(input.siteUrl.value ?? ''),
								),
					input.needsReauth
						? Button(h, { size: 'sm', variant: 'destructive' })
								.on('click', input.onInstall)
								.children(`Reconnect ${input.label}`)
						: undefined,
				)
			: Button(h, { variant: 'outline' })
					.on('click', input.onInstall)
					.children(Icon(h, 'Link2', Link2, { class: 'mr-2 h-4 w-4' }), `Connect ${input.label}`),
	)

const searchOf = (name: string): unknown => {
	// SAFETY: the router parsed the search into an object keyed by param name.
	const search = readRouter().state.location.search as Readonly<Record<string, unknown>>
	return search[name]
}

// `IntegrationsSection(h, { props: {} })`.
export const IntegrationsSection = Html.component({
	name: 'IntegrationsSection',
	model: Schema.Struct({
		// `useIntegrationCapabilities()`: fetched once per session. An integration's status polling starts only after this
		// answers and says the integration is set up.
		capabilities: opaque<CapabilitiesState>(),
		// Each `useQuery`: null until the observer has reported, as the hook's first render was loading.
		orgSettings: Schema.NullOr(opaque<QueryObserverResult<OrgSettings>>()),
		jiraStatus: Schema.NullOr(opaque<QueryObserverResult<JiraStatus>>()),
		linearStatus: Schema.NullOr(opaque<QueryObserverResult<LinearStatus>>()),
		// `useSearch({ from: '/settings' })`.
		github: GitHubSearch,
		githubError: GitHubErrorSearch,
		// `isPending` of each mutation.
		disconnectJiraPending: Schema.Boolean,
		disconnectLinearPending: Schema.Boolean,
		orgSettingsPending: Schema.Boolean,
	}),
	message: IntegrationsSectionMessage,
}).make({
	init: () => ({
		capabilities: initialIntegrationCapabilities(),
		orgSettings: null,
		jiraStatus: null,
		linearStatus: null,
		github: readGitHubSearch(searchOf('github')),
		githubError: readGitHubErrorSearch(searchOf('github_error')),
		disconnectJiraPending: false,
		disconnectLinearPending: false,
		orgSettingsPending: false,
	}),
	update: {
		ChangedCapabilities: ($, { capabilities }) => $.evolve({ capabilities }),
		ChangedOrgSettings: ($, { settings }) => $.evolve({ orgSettings: settings }),
		ChangedJiraStatus: ($, { status }) => $.evolve({ jiraStatus: status }),
		ChangedLinearStatus: ($, { status }) => $.evolve({ linearStatus: status }),
		ChangedGitHubSearch: ($, { github }) => $.evolve({ github }),
		ChangedGitHubErrorSearch: ($, { githubError }) => $.evolve({ githubError }),
		RequestedDisconnect: ($, { provider }) =>
			provider === 'jira'
				? $.evolve({ disconnectJiraPending: true }).run(DisconnectJira.make({}))
				: $.evolve({ disconnectLinearPending: true }).run(DisconnectLinear.make({})),
		RequestedOrgSettingsUpdate: ($, { variables }) =>
			$.evolve({ orgSettingsPending: true }).run(UpdateOrgSettings.make(variables)),
		RequestedConnect: ($, { provider }) => $.run(StartInstall.make({ provider })),
		SettledDisconnect: ($, { provider }) =>
			provider === 'jira'
				? $.evolve({ disconnectJiraPending: false })
				: $.evolve({ disconnectLinearPending: false }),
		SettledOrgSettingsUpdate: ($) => $.evolve({ orgSettingsPending: false }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'capabilities',
			integrationCapabilitiesStream().pipe(
				Stream.map((capabilities) => IntegrationsSectionMessage.ChangedCapabilities({ capabilities })),
			),
		),
		Subscription.make(
			'org-settings',
			apiQueryStream((api) =>
				api.queryClient.auth.admin.organizations.settings.get.queryOptions({
					input: {},
					refetchInterval: 10_000,
				}),
			).pipe(Stream.map((settings) => IntegrationsSectionMessage.ChangedOrgSettings({ settings }))),
		),
		Subscription.make('jira-status', [isIntegrationAvailable(model.capabilities, 'jira')], ([enabled]) =>
			apiQueryStream((api) =>
				api.queryClient.integrations.jira.getStatus.queryOptions({
					input: {},
					enabled,
					refetchInterval: 10_000,
				}),
			).pipe(Stream.map((status) => IntegrationsSectionMessage.ChangedJiraStatus({ status }))),
		),
		Subscription.make('linear-status', [isIntegrationAvailable(model.capabilities, 'linear')], ([enabled]) =>
			apiQueryStream((api) =>
				api.queryClient.integrations.linear.getStatus.queryOptions({
					input: {},
					enabled,
					refetchInterval: 10_000,
				}),
			).pipe(Stream.map((status) => IntegrationsSectionMessage.ChangedLinearStatus({ status }))),
		),
		Subscription.make(
			'github-search',
			searchParamStream('github').pipe(
				Stream.map((value) =>
					IntegrationsSectionMessage.ChangedGitHubSearch({ github: readGitHubSearch(value) }),
				),
			),
		),
		Subscription.make(
			'github-error-search',
			searchParamStream('github_error').pipe(
				Stream.map((value) =>
					IntegrationsSectionMessage.ChangedGitHubErrorSearch({ githubError: readGitHubErrorSearch(value) }),
				),
			),
		),
	],
	view: (h, model) => {
		const msg = IntegrationsSectionMessage
		const orgSettings = model.orgSettings?.data
		const jira = model.jiraStatus?.data
		const linear = model.linearStatus?.data
		const switchDisabled = model.orgSettings === null || model.orgSettings.isLoading || model.orgSettingsPending
		const githubCallbackResult = model.githubError ?? model.github ?? undefined
		const { capabilities } = model

		const heading = h.div
			.class('mb-4')
			.children(
				h.h2.class('text-base font-semibold').children('Integrations'),
				h.p
					.class('text-sm text-muted-foreground')
					.children('Connect the tools your organization already uses.'),
			)

		if (capabilities.status === 'checking') {
			return h.section
				.attr('aria-busy', 'true')
				.children(
					heading,
					h.p.class('text-sm text-muted-foreground').children('Checking which integrations are set up…'),
				)
		}

		return h.section.children(
			heading,
			h.div.class('space-y-6').children(
				isIntegrationNotSetUp(capabilities, 'github')
					? IntegrationUnavailableNotice(h, { integration: 'GitHub' })
					: WiredGitHubIntegrationCard(h, {
							props: { callbackResult: githubCallbackResult },
							onEmit: {
								ChangedEnabled: ({ enabled }) =>
									msg.RequestedOrgSettingsUpdate({
										variables: { githubIntegrationEnabled: enabled },
									}),
							},
						}),
				Separator(h),
				// Jira Integration
				isIntegrationNotSetUp(capabilities, 'jira')
					? IntegrationUnavailableNotice(h, { integration: 'Jira' })
					: providerBlock(h, {
							key: 'jira',
							label: 'Jira',
							docsUrl: JIRA_INTEGRATION_DOCS_URL,
							description: 'Connect your Jira Cloud instance to create tasks from Jira tickets.',
							enableLabel: 'Enable Jira Integration',
							enableDescription: 'Allow users to create tasks from Jira tickets.',
							connected: jira?.connected === true,
							needsReauth: jira?.needsReauth === true,
							enabled: orgSettings?.jiraIntegrationEnabled ?? false,
							switchDisabled,
							disconnectPending: model.disconnectJiraPending,
							siteUrl: { value: jira?.siteUrl },
							onDisconnect: msg.RequestedDisconnect({ provider: 'jira' }),
							onToggle: (checked) =>
								msg.RequestedOrgSettingsUpdate({ variables: { jiraIntegrationEnabled: checked } }),
							onInstall: msg.RequestedConnect({ provider: 'jira' }),
						}),
				Separator(h),
				// Linear Integration
				isIntegrationNotSetUp(capabilities, 'linear')
					? IntegrationUnavailableNotice(h, { integration: 'Linear' })
					: providerBlock(h, {
							key: 'linear',
							label: 'Linear',
							docsUrl: LINEAR_INTEGRATION_DOCS_URL,
							description: 'Connect your Linear workspace to sync issue status and link artifacts.',
							enableLabel: 'Enable Linear Integration',
							enableDescription: 'Allow users to create tasks from Linear issues.',
							connected: linear?.connected === true,
							needsReauth: linear?.needsReauth === true,
							enabled: orgSettings?.linearIntegrationEnabled ?? false,
							switchDisabled,
							disconnectPending: model.disconnectLinearPending,
							onDisconnect: msg.RequestedDisconnect({ provider: 'linear' }),
							onToggle: (checked) =>
								msg.RequestedOrgSettingsUpdate({ variables: { linearIntegrationEnabled: checked } }),
							onInstall: msg.RequestedConnect({ provider: 'linear' }),
						}),
				Separator(h),
				isIntegrationNotSetUp(capabilities, 'slack')
					? IntegrationUnavailableNotice(h, { integration: 'Slack' })
					: SlackIntegrationCard(h, {}),
				capabilities.status === 'known' && Separator(h),
				capabilities.status === 'known' && EmailIntegrationCard(h, { email: capabilities.capabilities.email }),
			),
		)
	},
})

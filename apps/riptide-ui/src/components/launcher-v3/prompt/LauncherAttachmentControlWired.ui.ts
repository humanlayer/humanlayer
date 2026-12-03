import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker.ui'
import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { ConnectIntegrationOutcome } from '@/hooks/useConnectIntegrationAction'
import { connectIntegration } from '@/hooks/useConnectIntegrationAction.ui'
import {
	changeGitHubIssueInput,
	debouncedIssueInputStream,
	ensureRememberedRepositoryKey,
	githubConnectionIds,
	githubConnectionsStream,
	githubIssuePreviewRequest,
	githubIssuePreviewStream,
	githubIssuePreviewSummary,
	githubRepositoriesStream,
	githubRepositoryOptions,
	rememberedRepositoryKeyStream,
	rememberRepositoryKey,
	repositoryKeyOf,
	selectedGitHubRepository,
	usableGitHubConnections,
	type GitHubConnectionsResult,
	type GitHubIssuePreviewResult,
	type GitHubRepositoriesResult,
} from '@/hooks/useGitHubIssuePreviewSource.ui'
import { deriveTicketAutoFetch } from '@/hooks/useTicketAutoFetch'
import { ticketAutoFetchStream } from '@/hooks/useTicketAutoFetch.ui'
import { formatShortcut, hotkeysCatalog } from '@/hotkeysCatalog'
import { integrationNotSetUpMessage } from '@/lib/integration-capabilities'
import { parseLinearIssueInput } from '@/lib/linear-issue-input'
import { generatePrefixedTaskSlug, generateTaskSlug } from '@/lib/task-slug'
import type { LauncherV3TicketAttachment, LauncherV3TicketProvider } from '@/modules/launcher-v3/launcher-v3-form'

import type { LauncherTicketIntegrationState } from './launcher-attachment-types'
import { LauncherAttachmentControlWithDialog } from './LauncherAttachmentControl.ui'
import { LauncherTicketDialog } from './LauncherTicketDialog.ui'

export const PROVIDER_SHORTCUTS = {
	linear: hotkeysCatalog.launcherV3.shortcuts.attachLinear,
	github: hotkeysCatalog.launcherV3.shortcuts.attachGitHub,
	jira: hotkeysCatalog.launcherV3.shortcuts.attachJira,
} as const

export function settingsIntegrationState({
	provider,
	configured,
	enabled,
	needsReauth,
}: {
	provider: 'Linear' | 'Jira'
	configured: boolean
	enabled: boolean
	needsReauth: boolean
}): LauncherTicketIntegrationState {
	if (!configured) {
		return { status: 'unsupported', description: integrationNotSetUpMessage(provider) }
	}
	if (needsReauth) {
		return {
			status: 'unavailable',
			description: `Reconnect ${provider} to import issues`,
			actionLabel: 'Reconnect',
		}
	}
	return enabled
		? { status: 'available', description: `Import from a ${provider} issue` }
		: { status: 'unavailable', description: `Connect ${provider} to import issues`, actionLabel: 'Connect' }
}

const TicketProvider = Schema.Literals(['linear', 'github', 'jira'])
const PROVIDERS = ['linear', 'github', 'jira'] as const

const Settings = Schema.Struct({
	linearConfigured: Schema.Boolean,
	jiraConfigured: Schema.Boolean,
	githubConfigured: Schema.Boolean,
	linearEnabled: Schema.Boolean,
	linearNeedsReauth: Schema.Boolean,
	jiraEnabled: Schema.Boolean,
	jiraNeedsReauth: Schema.Boolean,
})

type TicketFetch = ReturnType<typeof deriveTicketAutoFetch>

// What the ticket queries read before either has answered: nothing fetched, no error.
const IDLE_QUERY = { data: undefined, error: null, isFetching: false }
const IDLE_TICKET_FETCH: TicketFetch = deriveTicketAutoFetch({
	watchedMode: 'inline',
	trimmedJiraId: '',
	linearMetadata: IDLE_QUERY,
	jiraIssue: IDLE_QUERY,
})
// What the GitHub queries read before they have answered: the connections are loading, no preview was asked.
const PENDING_CONNECTIONS = { data: undefined, isLoading: true }
const IDLE_PREVIEW = { data: undefined, isFetching: false, error: null }

// The form's `ticket` value comes in as a prop, and an attached ticket goes out as an event.
export const LauncherAttachmentControlWiredProps = Schema.Struct({
	ticket: Schema.NullOr(opaque<LauncherV3TicketAttachment>()),
	disabled: Schema.optional(Schema.Boolean),
})

export const LauncherAttachmentControlWiredModel = Schema.Struct({
	activeProvider: Schema.NullOr(TicketProvider),
	input: Schema.String,
	// `useDebounce(input, 400)`.
	debouncedInput: Schema.String,
	settings: Settings,
	ticketFetch: opaque<TicketFetch>(),
	// What `useGitHubIssuePreviewSource` kept: the connections are null until their Subscription answered.
	connections: Schema.NullOr(opaque<GitHubConnectionsResult>()),
	repositoryResults: opaque<ReadonlyArray<GitHubRepositoriesResult>>(),
	preview: Schema.NullOr(opaque<GitHubIssuePreviewResult>()),
	debouncedIssueInput: Schema.String,
	rememberedRepositoryKey: Schema.NullOr(Schema.String),
	selectedRepositoryKey: Schema.NullOr(Schema.String),
})

export const LauncherAttachmentControlWiredMessage = UiSchema.TaggedEnum({
	ChangedSettings: { settings: Settings },
	DebouncedInput: { value: Schema.String },
	ChangedTicketFetch: { fetch: opaque<TicketFetch>() },
	ChangedGitHubConnections: { result: opaque<GitHubConnectionsResult>() },
	ChangedGitHubRepositories: { results: opaque<ReadonlyArray<GitHubRepositoriesResult>>() },
	ChangedGitHubPreview: { result: opaque<GitHubIssuePreviewResult>() },
	DebouncedGitHubIssueInput: { value: Schema.String },
	ChangedRememberedRepositoryKey: { key: Schema.NullOr(Schema.String) },
	// A hotkey, the add menu and the connect action of the control all ask for a provider.
	RequestedProvider: { provider: TicketProvider },
	RequestedAddFilesControl: { files: Schema.Array(Schema.instanceOf(File)) },
	CompletedConnectIntegration: {
		provider: TicketProvider,
		outcome: Schema.Literals(['already-connected', 'started', 'failed']),
	},
	UpdatedTicketDialogInput: { value: Schema.String },
	PickedTicketDialogRepository: { repository: opaque<GitHubRepositoryOption>() },
	RequestedAttachTicketDialog: {},
	RequestedCloseTicketDialog: {},
})

export const LauncherAttachmentControlWiredEvents = UiSchema.TaggedEnum({
	AttachedTicket: { ticket: opaque<LauncherV3TicketAttachment>() },
	RequestedAddFiles: { files: Schema.Array(Schema.instanceOf(File)) },
})

type Props = typeof LauncherAttachmentControlWiredProps.Type
type Model = typeof LauncherAttachmentControlWiredModel.Type
type Message = typeof LauncherAttachmentControlWiredMessage.Type

const settingsOf = (state: ReturnType<typeof useSettingsStore.getState>) => ({
	linearConfigured: state.linearConfigured,
	jiraConfigured: state.jiraConfigured,
	githubConfigured: state.githubConfigured,
	linearEnabled: state.linearEnabled,
	linearNeedsReauth: state.linearNeedsReauth,
	jiraEnabled: state.jiraEnabled,
	jiraNeedsReauth: state.jiraNeedsReauth,
})

export const ConnectProviderIntegration = Command.make(
	'app/launcherV3/ConnectProviderIntegration',
	{ args: { provider: TicketProvider } },
	({ provider }) =>
		connectIntegration(provider).pipe(
			Effect.map(
				(outcome: ConnectIntegrationOutcome): Message =>
					LauncherAttachmentControlWiredMessage.CompletedConnectIntegration({ provider, outcome }),
			),
		),
)

// What `useLocalStorage` did on mount in the GitHub source hook.
export const EnsureRememberedRepositoryKey = Command.make('app/launcherV3/EnsureRememberedRepositoryKey', {}, () =>
	ensureRememberedRepositoryKey.pipe(Effect.as(Component.noop)),
)

// `setRememberedRepositoryKey(key)`.
const RememberRepositoryKey = Command.make(
	'app/launcherV3/RememberRepositoryKey',
	{ args: { key: Schema.String } },
	({ key }) => rememberRepositoryKey(key).pipe(Effect.as(Component.noop)),
)

// The input the GitHub hook was given: the ticket field only feeds it while GitHub is the provider.
const githubIssueInputOf = (model: Model): string => (model.activeProvider === 'github' ? model.input : '')

// What `useGitHubIssuePreviewSource({ enabled: true, ... })` returned.
const githubOf = (model: Model) => {
	const connections = model.connections ?? PENDING_CONNECTIONS
	const usableConnections = usableGitHubConnections(connections)
	const { repositories, selectableRepositories } = githubRepositoryOptions(usableConnections, model.repositoryResults)
	const summary = githubIssuePreviewSummary({
		issueInput: githubIssueInputOf(model),
		isConfigured: model.settings.githubConfigured,
		connections,
		repositoryResults: model.repositoryResults,
		preview: model.preview ?? IDLE_PREVIEW,
		usableConnections,
		selectableRepositories,
	})
	return {
		...summary,
		// Results for the usable connections arrive a tick after the connections do: React's `useQueries` was loading then.
		isLoadingRepositories:
			summary.isLoadingRepositories || model.repositoryResults.length !== usableConnections.length,
		repositories,
		selectableRepositories,
		selectedRepository: selectedGitHubRepository({
			selectableRepositories,
			selectedRepositoryKey: model.selectedRepositoryKey,
			rememberedRepositoryKey: model.rememberedRepositoryKey,
		}),
	}
}

type GitHubRead = ReturnType<typeof githubOf>

const integrationsOf = (
	model: Model,
	github: GitHubRead,
): Readonly<Record<LauncherV3TicketProvider, LauncherTicketIntegrationState>> => {
	const { linearConfigured, linearEnabled, linearNeedsReauth, jiraConfigured, jiraEnabled, jiraNeedsReauth } =
		model.settings
	const githubState = ((): LauncherTicketIntegrationState => {
		if (!github.isConfigured) {
			return { status: 'unsupported', description: integrationNotSetUpMessage('GitHub') }
		}
		if (github.isLoadingRepositories) {
			return { status: 'loading', description: 'Checking installed GitHub repositories' }
		}
		return github.isEnabled
			? { status: 'available', description: 'Import from an installed repository' }
			: {
					status: 'unavailable',
					description: github.disabledReason ?? 'Connect GitHub to import issues',
					actionLabel: 'Connect',
				}
	})()
	return {
		linear: settingsIntegrationState({
			provider: 'Linear',
			configured: linearConfigured,
			enabled: linearEnabled,
			needsReauth: linearNeedsReauth,
		}),
		github: githubState,
		jira: settingsIntegrationState({
			provider: 'Jira',
			configured: jiraConfigured,
			enabled: jiraEnabled,
			needsReauth: jiraNeedsReauth,
		}),
	}
}

// One resolved candidate per provider; attaching stores it on the form.
const resolvedOf = (model: Model, github: GitHubRead): LauncherV3TicketAttachment | null => {
	const { activeProvider, debouncedInput, ticketFetch } = model
	if (activeProvider === 'linear') {
		const parsed = parseLinearIssueInput(debouncedInput)
		if (!parsed.ok || !ticketFetch.linearName) {
			return null
		}
		return {
			provider: 'linear',
			ticketId: parsed.issueId.toUpperCase(),
			name: ticketFetch.linearName,
			slug: ticketFetch.linearSlug ?? generateTaskSlug(ticketFetch.linearName),
			url: ticketFetch.linearTicketUrl,
			githubRepository: null,
		}
	}
	if (activeProvider === 'jira') {
		if (!ticketFetch.jiraName) {
			return null
		}
		return {
			provider: 'jira',
			ticketId: debouncedInput.trim().toUpperCase(),
			name: ticketFetch.jiraName,
			slug: ticketFetch.jiraSlug ?? generateTaskSlug(ticketFetch.jiraName),
			url: ticketFetch.jiraTicketUrl,
			githubRepository: null,
		}
	}
	if (activeProvider === 'github') {
		if (!github.preview || !github.selectedRepository) {
			return null
		}
		const { issueNumber, title, url, repository } = github.preview
		return {
			provider: 'github',
			ticketId: String(issueNumber),
			name: `[${repository.fullName}#${issueNumber}] ${title}`,
			slug: generatePrefixedTaskSlug(
				`${repository.fullName.replace('/', '-')}-${issueNumber}-`.toLowerCase(),
				title,
			),
			url,
			githubRepository: github.selectedRepository,
		}
	}
	return null
}

const dialogErrorOf = (model: Model, github: GitHubRead): string | null => {
	const { activeProvider, debouncedInput, ticketFetch } = model
	if (activeProvider === 'linear') {
		const linearInputError =
			debouncedInput.trim() && !parseLinearIssueInput(debouncedInput).ok ? 'Enter a Linear issue ID or URL' : null
		return ticketFetch.linearLookupError?.message ?? linearInputError
	}
	if (activeProvider === 'jira') {
		return ticketFetch.jiraLookupError?.message ?? null
	}
	return activeProvider === 'github' ? github.inputError : null
}

const dialogLoadingOf = (model: Model, github: GitHubRead): boolean => {
	const { activeProvider, input, debouncedInput, ticketFetch } = model
	if (activeProvider === 'linear') {
		return ticketFetch.isFetchingTicket || input !== debouncedInput
	}
	if (activeProvider === 'jira') {
		return ticketFetch.isFetchingJiraTicket || input !== debouncedInput
	}
	return activeProvider === 'github' ? github.isLoadingRepositories || github.isFetchingPreview : false
}

// `openDialog(provider)`: a ticket already attached from this provider starts the dialog on its id.
const openDialogFields = (props: Props, provider: LauncherV3TicketProvider) => ({
	activeProvider: provider,
	input: props.ticket?.provider === provider ? props.ticket.ticketId : '',
})

const providerHotkey = (provider: LauncherV3TicketProvider) =>
	Subscription.make(
		`${provider}-hotkey`,
		hotkeyStream(PROVIDER_SHORTCUTS[provider].reactHotkeys, {
			enableOnFormTags: true,
			enableOnContentEditable: true,
			scopes: [HOTKEY_SCOPES.TASK_NEW],
			preventDefault: true,
			stopPropagation: true,
		}).pipe(Stream.map(() => LauncherAttachmentControlWiredMessage.RequestedProvider({ provider }))),
	)

/**
 * `LauncherAttachmentControlWired(h, { props: { ticket, disabled? }, onEmit: { AttachedTicket: ({ ticket }) => msg,
 * RequestedAddFiles: ({ files }) => msg } })`: the add-context control and its ticket dialog. Looks the ticket up in
 * Linear, GitHub or Jira while the user types, and attaches the resolved one.
 */
export const LauncherAttachmentControlWired = Html.component({
	name: 'LauncherAttachmentControlWired',
	props: LauncherAttachmentControlWiredProps,
	model: LauncherAttachmentControlWiredModel,
	message: LauncherAttachmentControlWiredMessage,
	events: LauncherAttachmentControlWiredEvents,
}).make({
	init: ($) =>
		$.set({
			activeProvider: null,
			input: '',
			debouncedInput: '',
			settings: settingsOf(useSettingsStore.getState()),
			ticketFetch: IDLE_TICKET_FETCH,
			connections: null,
			repositoryResults: [],
			preview: null,
			debouncedIssueInput: '',
			rememberedRepositoryKey: null,
			selectedRepositoryKey: null,
		}).run(EnsureRememberedRepositoryKey.make()),
	update: {
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		DebouncedInput: ($, { value }) => $.evolve({ debouncedInput: value }),
		ChangedTicketFetch: ($, { fetch }) => $.evolve({ ticketFetch: fetch }),
		ChangedGitHubConnections: ($, { result }) => $.evolve({ connections: result }),
		ChangedGitHubRepositories: ($, { results }) => $.evolve({ repositoryResults: results }),
		ChangedGitHubPreview: ($, { result }) => $.evolve({ preview: result }),
		DebouncedGitHubIssueInput: ($, { value }) => $.evolve({ debouncedIssueInput: value }),
		ChangedRememberedRepositoryKey: ($, { key }) => $.evolve({ rememberedRepositoryKey: key }),
		RequestedProvider: ($, { provider }) => {
			const integration = integrationsOf($.model, githubOf($.model))[provider]
			if ($.props.disabled === true || integration.status === 'loading' || integration.status === 'unsupported') {
				return $.model
			}
			return integration.status === 'unavailable'
				? $.run(ConnectProviderIntegration.make({ provider }))
				: $.evolve(openDialogFields($.props, provider))
		},
		RequestedAddFilesControl: ($, { files }) =>
			$.emit(LauncherAttachmentControlWiredEvents.RequestedAddFiles({ files })),
		// The stale-store case: the settings re-check finds the provider already connected, so opening the dialog is what the user asked for.
		CompletedConnectIntegration: ($, { provider, outcome }) =>
			outcome === 'already-connected' ? $.evolve(openDialogFields($.props, provider)) : $.model,
		UpdatedTicketDialogInput: ($, { value }) => {
			if ($.model.activeProvider !== 'github') {
				return $.evolve({ input: value })
			}
			const change = changeGitHubIssueInput(value, githubOf($.model).selectableRepositories)
			if (change.repository === null) {
				return $.evolve({ input: change.issueInput })
			}
			const key = repositoryKeyOf(change.repository)
			return $.evolve({ input: change.issueInput, selectedRepositoryKey: key }).run(
				RememberRepositoryKey.make({ key }),
			)
		},
		PickedTicketDialogRepository: ($, { repository }) => {
			const key = repositoryKeyOf(repository)
			return $.evolve({ selectedRepositoryKey: key }).run(RememberRepositoryKey.make({ key }))
		},
		// Replacing an existing ticket is an explicit user action: the dialog was opened from the add menu and confirmed here.
		RequestedAttachTicketDialog: ($) => {
			const resolved = resolvedOf($.model, githubOf($.model))
			return resolved === null
				? $.model
				: $.evolve({ activeProvider: null, input: '' }).emit(
						LauncherAttachmentControlWiredEvents.AttachedTicket({ ticket: resolved }),
					)
		},
		RequestedCloseTicketDialog: ($) => $.evolve({ activeProvider: null, input: '' }),
	},
	subscriptions: ($) => {
		const { model } = $
		const { activeProvider, debouncedInput } = model
		const usableConnections = model.connections === null ? [] : usableGitHubConnections(model.connections)
		// Without GitHub keys on this deployment nothing can answer, so no query runs.
		const githubEnabled = model.settings.githubConfigured
		const request = githubIssuePreviewRequest({
			enabled: githubEnabled,
			selectedRepository: githubOf(model).selectedRepository,
			debouncedIssueInput: model.debouncedIssueInput,
		})
		return [
			Subscription.make(
				'settings',
				zustandStream(useSettingsStore).pipe(
					Stream.map((state) =>
						LauncherAttachmentControlWiredMessage.ChangedSettings({ settings: settingsOf(state) }),
					),
				),
			),
			Subscription.make('debounced-input', [model.input], ([value]) =>
				Stream.fromEffect(
					Effect.sleep('400 millis').pipe(
						Effect.as(LauncherAttachmentControlWiredMessage.DebouncedInput({ value })),
					),
				),
			),
			Subscription.make(
				'ticket-fetch',
				[
					activeProvider ?? 'inline',
					activeProvider === 'linear' ? debouncedInput : '',
					activeProvider === 'jira' ? debouncedInput : '',
				],
				([watchedMode, debouncedTicketId, debouncedJiraTicketId]) =>
					ticketAutoFetchStream({ watchedMode, debouncedTicketId, debouncedJiraTicketId }).pipe(
						Stream.map((fetch) => LauncherAttachmentControlWiredMessage.ChangedTicketFetch({ fetch })),
					),
			),
			Subscription.make('github-connections', [githubEnabled], ([enabled]) =>
				githubConnectionsStream(enabled).pipe(
					Stream.map((result) => LauncherAttachmentControlWiredMessage.ChangedGitHubConnections({ result })),
				),
			),
			Subscription.make(
				'github-repositories',
				[githubConnectionIds(usableConnections), githubEnabled],
				([connectionIds, enabled]) =>
					githubRepositoriesStream(connectionIds, enabled).pipe(
						Stream.map((results) =>
							LauncherAttachmentControlWiredMessage.ChangedGitHubRepositories({ results }),
						),
					),
			),
			Subscription.make(
				'github-preview',
				[request.enabled, request.connectionId, request.repositoryId, request.issueInput],
				([enabled, connectionId, repositoryId, issueInput]) =>
					githubIssuePreviewStream({ enabled, connectionId, repositoryId, issueInput }).pipe(
						Stream.map((result) => LauncherAttachmentControlWiredMessage.ChangedGitHubPreview({ result })),
					),
			),
			Subscription.make('debounced-github-issue-input', [githubIssueInputOf(model)], ([issueInput]) =>
				debouncedIssueInputStream(issueInput).pipe(
					Stream.map((value) => LauncherAttachmentControlWiredMessage.DebouncedGitHubIssueInput({ value })),
				),
			),
			Subscription.make(
				'remembered-repository-key',
				rememberedRepositoryKeyStream().pipe(
					Stream.map((key) => LauncherAttachmentControlWiredMessage.ChangedRememberedRepositoryKey({ key })),
				),
			),
			...PROVIDERS.map(providerHotkey),
		]
	},
	view: (h, model) => {
		const { activeProvider, input } = model
		const { ticket, disabled } = h.props
		const github = githubOf(model)
		const resolved = resolvedOf(model, github)
		const dialogError = dialogErrorOf(model, github)
		const dialogLoading = dialogLoadingOf(model, github)

		return LauncherAttachmentControlWithDialog(h, {
			props: {
				ticket,
				integrations: integrationsOf(model, github),
				providerShortcuts: {
					linear: formatShortcut(PROVIDER_SHORTCUTS.linear.display),
					github: formatShortcut(PROVIDER_SHORTCUTS.github.display),
					jira: formatShortcut(PROVIDER_SHORTCUTS.jira.display),
				},
				disabled,
			},
			onEmit: {
				RequestedAddTicket: ({ provider }) =>
					LauncherAttachmentControlWiredMessage.RequestedProvider({ provider }),
				RequestedConnectIntegration: ({ provider }) =>
					LauncherAttachmentControlWiredMessage.RequestedProvider({ provider }),
				RequestedAddFiles: ({ files }) =>
					LauncherAttachmentControlWiredMessage.RequestedAddFilesControl({ files }),
			},
			slots: {
				dialog: LauncherTicketDialog(h, {
					props: {
						provider: activeProvider,
						input,
						loading: dialogLoading && Boolean(input.trim()),
						error: input.trim() ? dialogError : null,
						resolvedName: resolved?.name ?? null,
						githubRepositories: github.repositories,
						selectedGitHubRepositoryId: github.selectedRepository?.repositoryId ?? null,
						disabled,
					},
					onEmit: {
						UpdatedInput: ({ value }) =>
							LauncherAttachmentControlWiredMessage.UpdatedTicketDialogInput({ value }),
						PickedGitHubRepository: ({ repository }) =>
							LauncherAttachmentControlWiredMessage.PickedTicketDialogRepository({ repository }),
						RequestedAttach: () => LauncherAttachmentControlWiredMessage.RequestedAttachTicketDialog(),
						RequestedClose: () => LauncherAttachmentControlWiredMessage.RequestedCloseTicketDialog(),
					},
				}),
			},
		})
	},
})

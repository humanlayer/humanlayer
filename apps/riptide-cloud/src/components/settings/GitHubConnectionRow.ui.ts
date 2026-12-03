import { UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { GitHubConnection } from '@humanlayer/riptide-api-contract/api/integrations/github/schemas'
import type { GitHubRepository } from '@humanlayer/riptide-api-contract/api/integrations/github/schemas'
import { Alert, AlertDescription, AlertTitle } from '@humanlayer/ui/components/alert.ui'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { format, formatDistanceToNow } from 'date-fns'
import { Schema } from 'effect'
import {
	Building2,
	ChevronDown,
	CircleCheck,
	ExternalLink,
	GitBranch,
	LoaderCircle,
	RefreshCw,
	ShieldAlert,
	ShieldCheck,
	TriangleAlert,
	Unplug,
	UserRound,
} from 'lucide'

import { GitHubRepositoryList } from './GitHubRepositoryList.ui'

// The grant carries whatever slugs GitHub names, so the roadmap below picks the ones this row
// explains rather than reading them off the payload's shape.
type PermissionKey = 'contents' | 'issues' | 'pull_requests' | 'metadata' | 'checks' | 'statuses'
type PermissionLevel = GitHubConnection['permissions'][PermissionKey]

const PERMISSION_LEVEL_RANK: Record<'read' | 'write', number> = { read: 1, write: 2 }

const levelRank = (level: PermissionLevel): number => (level ? PERMISSION_LEVEL_RANK[level] : 0)

interface RoadmapPermission {
	readonly key: PermissionKey
	readonly label: string
	readonly required: 'read' | 'write'
}

// The permissions the GitHub App requests up front (contents/issues/pull_requests: write,
// metadata/checks/statuses: read). The settings card compares the persisted grant against
// each and names every shortfall, matching the service's requirement map.
const GITHUB_PERMISSION_ROADMAP: ReadonlyArray<RoadmapPermission> = [
	{ key: 'issues', label: 'Issues', required: 'write' },
	{ key: 'contents', label: 'Repository contents', required: 'write' },
	{ key: 'pull_requests', label: 'Pull requests', required: 'write' },
	{ key: 'metadata', label: 'Metadata', required: 'read' },
	{ key: 'checks', label: 'Checks', required: 'read' },
	{ key: 'statuses', label: 'Commit statuses', required: 'read' },
]

interface PermissionStatus extends RoadmapPermission {
	readonly granted: PermissionLevel
	readonly satisfied: boolean
}

export function describePermissions(connection: GitHubConnection): ReadonlyArray<PermissionStatus> {
	return GITHUB_PERMISSION_ROADMAP.map((permission) => {
		const granted = connection.permissions[permission.key]
		return {
			...permission,
			granted,
			satisfied: levelRank(granted) >= PERMISSION_LEVEL_RANK[permission.required],
		}
	})
}

export const formatTimestamp = (value: number): string => format(new Date(value), 'PPp')

export const formatRelative = (value: number): string => formatDistanceToNow(new Date(value), { addSuffix: true })

export const GitHubConnectionRowProps = Schema.Struct({
	connection: opaque<GitHubConnection>(),
	repositories: Schema.optional(opaque<ReadonlyArray<GitHubRepository>>()),
	repositoriesLoading: Schema.optional(Schema.Boolean),
	repositoriesError: Schema.optional(Schema.Boolean),
	refreshPending: Schema.optional(Schema.Boolean),
	disconnectPending: Schema.optional(Schema.Boolean),
	disconnectError: Schema.optional(Schema.Boolean),
	repairPending: Schema.optional(Schema.Boolean),
	defaultDetailsOpen: Schema.optional(Schema.Boolean),
	defaultDisconnectDialogOpen: Schema.optional(Schema.Boolean),
})

// `onOpenRepositories`, `onRefresh`, `onDisconnect` and `onRepair` of the React props.
export const GitHubConnectionRowEvents = UiSchema.TaggedEnum({
	OpenedRepositories: {},
	Refreshed: {},
	Disconnected: {},
	Repaired: {},
})

const GitHubConnectionRowMessage = UiSchema.TaggedEnum({
	ToggledDetails: {},
	ClickedRefresh: {},
	ClickedRepair: {},
	ClickedDisconnect: {},
	ClickedConfirmDisconnect: {},
	ChangedDisconnectDialogOpen: { open: Schema.Boolean },
})

// `GitHubConnectionRow(h, { props: { connection, repositories, ... }, onEmit: { OpenedRepositories, Refreshed, Disconnected, Repaired } })`.
// Owns the repositories disclosure and the disconnect dialog; every other state is a prop.
export const GitHubConnectionRow = Html.component({
	name: 'GitHubConnectionRow',
	props: GitHubConnectionRowProps,
	model: Schema.Struct({ detailsOpen: Schema.Boolean, disconnectDialogOpen: Schema.Boolean }),
	message: GitHubConnectionRowMessage,
	events: GitHubConnectionRowEvents,
}).make({
	init: ({ props }) => ({
		detailsOpen: props.defaultDetailsOpen ?? false,
		disconnectDialogOpen: props.defaultDisconnectDialogOpen ?? false,
	}),
	update: {
		ToggledDetails: ($) => {
			const next = !$.model.detailsOpen
			const evolved = $.evolve({ detailsOpen: next })
			return next ? evolved.emit(GitHubConnectionRowEvents.OpenedRepositories()) : evolved
		},
		ClickedRefresh: ($) => $.emit(GitHubConnectionRowEvents.Refreshed()),
		ClickedRepair: ($) => $.emit(GitHubConnectionRowEvents.Repaired()),
		ClickedDisconnect: ($) => $.evolve({ disconnectDialogOpen: true }),
		ClickedConfirmDisconnect: ($) => $.emit(GitHubConnectionRowEvents.Disconnected()),
		ChangedDisconnectDialogOpen: ($, { open }) => $.evolve({ disconnectDialogOpen: open }),
	},
	view: (h, model) => {
		const {
			connection,
			repositories,
			repositoriesLoading = false,
			repositoriesError = false,
			refreshPending = false,
			disconnectPending = false,
			disconnectError = false,
			repairPending = false,
		} = h.props

		const suspended = connection.status === 'suspended'
		const needsReauth = connection.needsReauth
		const missingPermissions = describePermissions(connection).filter((permission) => !permission.satisfied)

		const statusBadge = () => {
			if (suspended) {
				return Badge(h, { variant: 'destructive', class: 'gap-1' }).children(
					Icon(h, 'ShieldAlert', ShieldAlert, { class: 'size-3' }),
					' Suspended',
				)
			}
			if (needsReauth) {
				return Badge(h, { variant: 'destructive', class: 'gap-1' }).children(
					Icon(h, 'TriangleAlert', TriangleAlert, { class: 'size-3' }),
					' Needs reconnection',
				)
			}
			return Badge(h, { variant: 'secondary', class: 'gap-1.5' }).children(
				Icon(h, 'GitBranch', GitBranch, { class: 'size-3' }),
				String(connection.repositoryCount),
				' ',
				connection.repositoryCount === 1 ? 'repository' : 'repositories',
			)
		}

		const suspendedAlert = () =>
			Alert(h, { variant: 'destructive', class: 'mt-3' }).children(
				Icon(h, 'ShieldAlert', ShieldAlert),
				AlertTitle(h).children('Installation suspended'),
				AlertDescription(h, { class: 'space-y-2' }).children(
					h.p.children(
						'Suspended by ',
						connection.suspendedByLogin ?? 'an unknown actor',
						connection.suspendedAt !== null ? ` on ${formatTimestamp(connection.suspendedAt)}` : undefined,
						'. Reconnecting will not fix it — a GitHub administrator must lift the suspension from the installation settings before Riptide can use this connection again.',
					),
					Button(h, {
						variant: 'outline',
						size: 'sm',
						element: h.a.attrs({ href: connection.managementUrl, target: '_blank', rel: 'noreferrer' }),
					}).children(
						'Open GitHub settings ',
						Icon(h, 'ExternalLink', ExternalLink, { class: 'ml-1.5 size-3.5' }),
					),
				),
			)

		const reauthAlert = () =>
			Alert(h, { variant: 'destructive', class: 'mt-3' }).children(
				Icon(h, 'TriangleAlert', TriangleAlert),
				AlertTitle(h).children('Reconnection required'),
				AlertDescription(h).children(
					'GitHub reported a credential problem for this installation. Reconnect to restore access; repositories and permissions are preserved.',
				),
			)

		const permissionsWarning = () =>
			h.div.class('mt-3 space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3').children(
				h.div
					.class('flex items-center gap-2 text-sm font-medium')
					.children(Icon(h, 'ShieldCheck', ShieldCheck, { class: 'size-4' }), ' Permissions'),
				h.p
					.class('text-xs')
					.children(
						'A GitHub admin needs to approve the updated permissions to get access to the latest integration features. Refresh this connection once that is done.',
					),
				h.p.class('flex items-start gap-2 text-xs').children(
					Icon(h, 'TriangleAlert', TriangleAlert, {
						class: 'mt-0.5 size-3.5 shrink-0 text-destructive',
					}),
					h.span.children(
						'Missing:',
						' ',
						...missingPermissions.map((permission, index) =>
							h.span
								.key(permission.key)
								.children(
									index > 0 ? ', ' : '',
									h.span.class('font-medium').children(permission.label),
									' (',
									permission.required,
									')',
								),
						),
					),
				),
			)

		const AccountIcon =
			connection.accountType === 'Organization'
				? Icon(h, 'Building2', Building2, { class: 'size-4' })
				: Icon(h, 'UserRound', UserRound, { class: 'size-4' })

		return h.div
			.attrs({ 'data-connection-id': connection.id })
			.class(cn('rounded-lg border bg-muted/30 p-4', suspended && 'border-destructive/50'))
			.children(
				h.div
					.class('flex flex-wrap items-start justify-between gap-3')
					.children(
						h.div
							.class('flex min-w-0 items-center gap-3')
							.children(
								h.div
									.class(
										'flex size-9 shrink-0 items-center justify-center rounded-md border bg-background',
									)
									.children(AccountIcon),
								h.div
									.class('min-w-0')
									.children(
										h.p.class('truncate text-sm font-medium').children(connection.accountLogin),
										h.p
											.class('text-xs text-muted-foreground')
											.children(`GitHub ${connection.accountType.toLowerCase()}`),
									),
							),
						h.div.class('flex items-center gap-2').children(statusBadge()),
					),
				suspended ? suspendedAlert() : undefined,
				!suspended && needsReauth ? reauthAlert() : undefined,
				!suspended && missingPermissions.length > 0 ? permissionsWarning() : undefined,
				h.dl
					.class('mt-3 grid grid-cols-1 gap-1 text-xs sm:grid-cols-2')
					.children(
						h.div
							.class('flex items-center justify-between gap-2 sm:justify-start')
							.children(
								h.dt.class('text-muted-foreground').children('Repository access'),
								h.dd
									.class('font-medium')
									.children(
										connection.repositorySelection === 'all'
											? 'All repositories'
											: 'Selected repositories',
									),
							),
						h.div
							.class('flex items-center justify-between gap-2 sm:justify-end')
							.children(
								h.dt.class('text-muted-foreground').children('Updated'),
								h.dd.class('font-medium').children(formatRelative(connection.lastReconciledAt)),
							),
					),
				h.div.class('mt-3 flex flex-wrap items-center gap-2').children(
					Button(h, { variant: 'ghost', size: 'sm', class: 'gap-1.5' })
						.attr('aria-expanded', String(model.detailsOpen))
						.on('click', GitHubConnectionRowMessage.ToggledDetails())
						.children(
							Icon(h, 'ChevronDown', ChevronDown, {
								class: cn('size-3.5 transition-transform', model.detailsOpen && 'rotate-180'),
							}),
							'Repositories',
						),
					Button(h, { variant: 'ghost', size: 'sm', class: 'gap-1.5' })
						.disabled(suspended || refreshPending)
						.on('click', GitHubConnectionRowMessage.ClickedRefresh())
						.children(
							Icon(h, 'RefreshCw', RefreshCw, {
								class: cn('size-3.5', refreshPending && 'animate-spin'),
							}),
							'Refresh',
						),
					Button(h, {
						variant: 'ghost',
						size: 'sm',
						class: 'gap-1.5',
						element: h.a.attrs({ href: connection.managementUrl, target: '_blank', rel: 'noreferrer' }),
					}).children(Icon(h, 'ExternalLink', ExternalLink, { class: 'size-3.5' }), ' Manage'),
					needsReauth && !suspended
						? Button(h, { variant: 'outline', size: 'sm', class: 'gap-1.5' })
								.disabled(repairPending)
								.on('click', GitHubConnectionRowMessage.ClickedRepair())
								.children(
									repairPending
										? Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-3.5 animate-spin' })
										: Icon(h, 'RefreshCw', RefreshCw, { class: 'size-3.5' }),
									'Reconnect',
								)
						: undefined,
					Button(h, {
						variant: 'ghost',
						size: 'sm',
						class: 'gap-1.5 text-destructive hover:text-destructive',
					})
						.on('click', GitHubConnectionRowMessage.ClickedDisconnect())
						.children(Icon(h, 'Unplug', Unplug, { class: 'size-3.5' }), ' Disconnect'),
				),
				disconnectError
					? h.p
							.class('mt-2 text-xs text-destructive')
							.children('Disconnect did not complete. Local access is preserved — try again.')
					: undefined,
				model.detailsOpen
					? h.div.class('mt-3 border-t pt-3').children(
							GitHubRepositoryList(h, {
								props: { repositories, loading: repositoriesLoading, error: repositoriesError },
							}),
						)
					: undefined,
				Dialog(h, {
					props: { open: model.disconnectDialogOpen },
					onEmit: {
						RequestedOpen: () => GitHubConnectionRowMessage.ChangedDisconnectDialogOpen({ open: true }),
						RequestedClose: () => GitHubConnectionRowMessage.ChangedDisconnectDialogOpen({ open: false }),
					},
					view: (dialog) =>
						DialogContent(h, dialog, {
							children: [
								DialogHeader(h).children(
									DialogTitle(h, dialog).children('Disconnect ', connection.accountLogin, '?'),
									DialogDescription(h, dialog).children(
										'Disconnecting uninstalls the Riptide GitHub App from this account. Riptide keeps no access to your code after you disconnect, and its repositories stop appearing in the new-task form.',
									),
								),
								Alert(h).children(
									Icon(h, 'CircleCheck', CircleCheck),
									AlertTitle(h).children('This only affects this installation'),
									AlertDescription(h).children(
										'Your other GitHub connections and the organization-wide switch stay unchanged.',
									),
								),
								disconnectError
									? h.p
											.class('text-sm text-destructive')
											.children(
												'GitHub could not confirm the uninstall. Nothing was removed — try again.',
											)
									: undefined,
								DialogFooter(h).children(
									Button(h, { variant: 'ghost' })
										.on(
											'click',
											GitHubConnectionRowMessage.ChangedDisconnectDialogOpen({ open: false }),
										)
										.children('Cancel'),
									Button(h, { variant: 'destructive' })
										.disabled(disconnectPending)
										.on('click', GitHubConnectionRowMessage.ClickedConfirmDisconnect())
										.children(
											disconnectPending
												? Icon(h, 'LoaderCircle', LoaderCircle, {
														class: 'mr-2 size-4 animate-spin',
													})
												: undefined,
											'Disconnect and uninstall',
										),
								),
							],
						}) ?? View.text(''),
				}),
			)
	},
})

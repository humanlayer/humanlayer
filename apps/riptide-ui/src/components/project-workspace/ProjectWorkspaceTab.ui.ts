import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import type { WorkspaceTreeNode } from '@humanlayer/ui/components/workspace-tab-pure.ui'
import { WorkspaceTabPure } from '@humanlayer/ui/components/workspace-tab-pure.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { AlertTriangle, Check, CircleDashed, Clock3, Monitor } from 'lucide'

import type { WorkspaceOwnerDisplay } from '@/components/workspace-owner-display'

import { projectWorkspaceRepositoryKey } from './project-workspace-repository-key'

export type WorkspaceStatus = RiptideApiOutputs['projectWorkspaces']['getStatus']
type Materialization = WorkspaceStatus['materializations'][number]
export type Repository = Materialization['repositories'][number]
export type SetupStage = Repository['status']['status']
export type DisplayState = 'success' | 'running' | 'queued' | 'failed' | 'skipped' | 'warning'

const setupStages: SetupStage[] = [
	'setup_requested',
	'checking_source',
	'cloning_source',
	'refreshing_source',
	'resolving_commit',
	'materializing',
	'publishing_branch',
	'copying_files',
	'running_setup_command',
	'done',
]

export const stageLabels: Record<SetupStage, string> = {
	setup_requested: 'Queued',
	checking_source: 'Check source',
	cloning_source: 'Clone source',
	refreshing_source: 'Refresh source',
	resolving_commit: 'Resolve commit',
	materializing: 'Worktree',
	publishing_branch: 'Publish branch',
	copying_files: 'Copy files',
	running_setup_command: 'Setup command',
	done: 'Ready',
}

export const stateStyles: Record<DisplayState, string> = {
	success: 'text-[var(--terminal-success)]',
	running: 'text-[var(--terminal-success)]',
	queued: 'text-muted-foreground',
	failed: 'text-destructive',
	skipped: 'text-amber-500',
	warning: 'text-[var(--terminal-warning)]',
}

export const stateLabels: Record<DisplayState, string> = {
	success: 'Success',
	running: 'Running',
	queued: 'Queued',
	failed: 'Failed',
	skipped: 'Skipped',
	warning: 'Warning',
}

export const withTrailingSlash = (path: string) => (path.endsWith('/') ? path : `${path}/`)

export function repositoryDisplayName(repositoryIdentity: string): string {
	const parts = repositoryIdentity.replace(/^\/+|\/+$/g, '').split('/')
	return parts.length > 2 ? parts.slice(1).join('/') : parts.join('/')
}

type OperationDetail = string | { readonly kind: 'source'; readonly preference: string; readonly selected: string }

interface SetupOperation {
	readonly id: string
	readonly name: string
	readonly stages: readonly SetupStage[]
	readonly completionStage: SetupStage
	readonly detail: OperationDetail
	readonly skippableStage?: 'copying_files' | 'running_setup_command'
	readonly warning?: boolean
}

export function operationState(
	repository: Repository,
	operation: Pick<SetupOperation, 'stages' | 'completionStage' | 'skippableStage' | 'warning'>,
): DisplayState {
	const setup = repository.status
	if (operation.skippableStage && setup.acceptedSkips.some((skip) => skip.stage === operation.skippableStage)) {
		return 'skipped'
	}
	if (setup.error && operation.stages.includes(setup.error.stage)) return 'failed'
	if (operation.warning) return 'warning'
	if (operation.stages.includes(setup.status)) return 'running'
	return setupStages.indexOf(setup.status) > setupStages.indexOf(operation.completionStage) ? 'success' : 'queued'
}

const repositoryOperations = (repository: Repository): readonly SetupOperation[] => {
	const setup = repository.status
	const sourcePreference =
		setup.sourcePolicy === 'filesystem_required'
			? 'Existing checkout'
			: setup.sourcePolicy === 'managed_clone'
				? 'Managed clone'
				: 'Legacy automatic selection'
	const sourceDetail: OperationDetail = {
		kind: 'source',
		preference: sourcePreference,
		selected:
			setup.sourcePath ?? (setup.sourcePolicy === 'managed_clone' ? 'Managed clone pending' : 'Not selected'),
	}
	const copyDetail = setup.copyResult
		? setup.copyResult.copiedFiles.length > 0
			? setup.copyResult.copiedFiles.join(', ')
			: 'No files copied'
		: repository.repository.copyGlobs.length > 0
			? repository.repository.copyGlobs.join(', ')
			: 'No files configured'
	const setupCommand = setup.setupCommandResult?.command ?? repository.repository.setupCommand
	const operations: SetupOperation[] = [
		{
			id: 'source',
			name: 'Source repository',
			stages: ['checking_source', 'cloning_source', 'refreshing_source'],
			completionStage: 'refreshing_source',
			detail: sourceDetail,
		},
		{
			id: 'commit',
			name: 'Resolve commit',
			stages: ['resolving_commit'],
			completionStage: 'resolving_commit',
			detail: setup.resolvedCommit
				? `Source ${setup.resolvedCommit.slice(0, 7)}`
				: repository.repository.defaultBranch,
		},
		{
			id: 'worktree',
			name: 'Worktree',
			stages: ['materializing'],
			completionStage: 'materializing',
			detail: setup.materialization?.path ?? 'Create worktree',
		},
	]
	if (repository.repository.autoPushBranch) {
		operations.push({
			id: 'publish',
			name: 'Publish branch',
			stages: ['publishing_branch'],
			completionStage: 'publishing_branch',
			detail:
				setup.branchPublishStatus === 'warning'
					? 'The branch could not be pushed. Setup continued.'
					: repository.repository.branch,
			warning: setup.branchPublishStatus === 'warning',
		})
	}
	operations.push(
		{
			id: 'copy',
			name: 'Copy files',
			stages: ['copying_files'],
			completionStage: 'copying_files',
			detail: copyDetail,
			skippableStage: 'copying_files',
		},
		{
			id: 'setup',
			name: 'Setup command',
			stages: ['running_setup_command'],
			completionStage: 'running_setup_command',
			detail: setupCommand || 'No command configured',
			skippableStage: 'running_setup_command',
		},
	)
	return operations
}

const operationDetail = (repository: Repository, operation: SetupOperation): OperationDetail => {
	const setup = repository.status
	if (setup.error && operation.stages.includes(setup.error.stage)) {
		return [
			setup.error.message,
			setup.error.exitCode === undefined ? null : `exit ${setup.error.exitCode}`,
			setup.error.stderr,
		]
			.filter(Boolean)
			.join(' - ')
	}
	const skip = operation.skippableStage
		? setup.acceptedSkips.find((candidate) => candidate.stage === operation.skippableStage)
		: undefined
	return skip?.message ?? operation.detail
}

const StateIcon = <Msg>(h: Html.H<Msg>, state: DisplayState) => {
	const className = `mt-0.5 size-4 shrink-0 ${stateStyles[state]}`
	if (state === 'success') {
		return Icon(h, 'Check', Check, { class: className })
	}
	if (state === 'failed' || state === 'warning') {
		return Icon(h, 'TriangleAlert', AlertTriangle, { class: className })
	}
	if (state === 'running') {
		return SyncGridAnimation(h, { variant: 'ring', synchronized: true, size: 'xs', class: className })
	}
	if (state === 'skipped') {
		return Icon(h, 'Clock3', Clock3, { class: className })
	}
	return Icon(h, 'CircleDashed', CircleDashed, { class: className })
}

const SetupOperationRow = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly name: string
		readonly detail: View.Content<Msg, never> | string | undefined
		readonly state: DisplayState
		readonly children?: View.Content<Msg, never> | undefined
	},
) => {
	const { name, detail, state, children } = input
	return h.div
		.class(
			`flex items-start gap-2.5 border-t border-border/50 py-2 first:border-t-0 ${state === 'failed' ? 'bg-destructive/5' : ''}`,
		)
		.attr('role', state === 'failed' ? 'alert' : undefined)
		.children(
			StateIcon(h, state),
			h.div
				.class('min-w-0 flex-1')
				.children(
					h.div.class('text-xs text-foreground').children(name),
					detail
						? h.div
								.class(`mt-0.5 break-words text-[11px] [overflow-wrap:anywhere] ${stateStyles[state]}`)
								.children(detail)
						: undefined,
					children,
				),
			h.span
				.class(`shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] ${stateStyles[state]}`)
				.children(stateLabels[state]),
		)
}

const sourceDetailContent = <Msg>(h: Html.H<Msg>, detail: Exclude<OperationDetail, string>) =>
	h.span
		.class('space-y-0.5')
		.children(
			h.span.class('block').children(`Source preference: ${detail.preference}`),
			h.span.class('block').children(`Selected source: ${detail.selected}`),
		)

const detailContent = <Msg>(h: Html.H<Msg>, detail: OperationDetail) =>
	typeof detail === 'string' ? detail : sourceDetailContent(h, detail)

const RepositorySuffix = <Msg>(h: Html.H<Msg>, repository: Repository) => {
	const setup = repository.status
	const skipped = setup.acceptedSkips.length > 0
	const warning = setup.branchPublishStatus === 'warning'
	let style = stateStyles.running
	if (setup.error) {
		style = stateStyles.failed
	} else if (setup.status === 'done') {
		style = stateStyles.success
	} else if (setup.status === 'setup_requested') {
		style = stateStyles.queued
	}
	const root = h.span.class(`flex items-center gap-1 whitespace-nowrap font-mono text-[10px] ${style}`)
	if (setup.error) {
		return root.children(Icon(h, 'TriangleAlert', AlertTriangle, { class: 'size-3' }), 'Failed')
	}
	if (setup.status === 'done') {
		return root.children(
			Icon(h, 'Check', Check, { class: 'size-3' }),
			`Ready${warning ? ' · warning' : skipped ? ' · skipped' : ''}`,
		)
	}
	if (setup.status === 'setup_requested') {
		return root.children(Icon(h, 'CircleDashed', CircleDashed, { class: 'size-3' }), 'Queued')
	}
	return root.children(
		SyncGridAnimation(h, {
			variant: 'ring',
			synchronized: true,
			size: 'xs',
			class: 'text-[var(--terminal-success)]',
		}),
		stageLabels[setup.status],
	)
}

interface RepositoryDetailsInput<Msg> {
	readonly repository: Repository
	readonly mutationsEnabled: boolean
	readonly busy: boolean
	readonly onRetry: Msg
	readonly onSkip: Msg
	readonly onChooseSource?: Msg | undefined
	readonly onSwitchToManaged?: Msg | undefined
}

const RepositoryDetails = <Msg>(h: Html.H<Msg>, input: RepositoryDetailsInput<Msg>) => {
	const { repository, mutationsEnabled, busy, onRetry, onSkip, onChooseSource, onSwitchToManaged } = input
	const operations = repositoryOperations(repository).map((operation) => ({
		...operation,
		state: operationState(repository, operation),
	}))
	const completed = operations.filter((operation) => ['success', 'skipped', 'warning'].includes(operation.state))
	const active = operations.filter((operation) => operation.state === 'running' || operation.state === 'failed')
	const canRecoverRequiredFilesystemSource =
		repository.status.sourcePolicy === 'filesystem_required' &&
		repository.status.status === 'checking_source' &&
		repository.status.error?.stage === 'checking_source'
	if (active.length === 0 && completed.every((operation) => operation.state === 'success')) {
		return undefined
	}

	const actionButton = (label: string, message: Msg | undefined, variant: 'default' | 'outline') => {
		const button = Button(h, { variant, size: 'sm', class: 'h-7 rounded-none px-2.5 text-xs' }).disabled(
			!mutationsEnabled || busy,
		)
		return (message === undefined ? button : button.on('click', () => message)).children(label)
	}

	return h.div.class('mt-1.5 ml-5 border-l border-border/60 pl-3').children(
		completed.length > 0
			? h.div.class('flex flex-wrap items-center gap-x-2 gap-y-0.5 py-1 text-[10px]').children(
					completed.map((operation) =>
						h.span
							.key(operation.id)
							.class(`inline-flex items-center gap-1 ${stateStyles[operation.state]}`)
							.children(
								operation.state === 'success'
									? Icon(h, 'Check', Check, { class: 'size-2.5' })
									: Icon(h, 'Clock3', Clock3, { class: 'size-2.5' }),
								`${operation.name}${
									operation.state === 'skipped'
										? ' skipped'
										: operation.state === 'warning'
											? ' warning'
											: ''
								}`,
							),
					),
				)
			: undefined,
		active.map((operation) => {
			const detail = operationDetail(repository, operation)
			return SetupOperationRow(h, {
				name: operation.name,
				detail: detail ? detailContent(h, detail) : undefined,
				state: operation.state,
				children:
					operation.state === 'failed'
						? h.div
								.class('mt-2 flex flex-wrap gap-1.5')
								.children(
									canRecoverRequiredFilesystemSource
										? [
												actionButton('Choose another folder', onChooseSource, 'default').key(
													'choose',
												),
												actionButton(
													busy ? 'Switching...' : 'Switch to managed clone',
													onSwitchToManaged,
													'outline',
												).key('managed'),
											]
										: actionButton(busy ? 'Retrying...' : 'Retry', onRetry, 'default'),
									operation.skippableStage
										? actionButton(busy ? 'Skipping...' : 'Skip step', onSkip, 'outline')
										: undefined,
								)
						: undefined,
			}).key(operation.id)
		}),
	)
}

export interface ProjectWorkspaceTabInput<Msg> {
	readonly status: WorkspaceStatus
	readonly mutationsEnabled: boolean
	readonly mutationsDisabledMessage?: string | undefined
	readonly busyRepositoryKey: string | null
	readonly ownersByUserId: ReadonlyMap<string, WorkspaceOwnerDisplay>
	/** The message the copy button on a workspace root sends, with the path to put on the clipboard. */
	readonly onCopyPath: (path: string) => Msg
	readonly onRetry: (repository: Repository) => Msg
	readonly onSkip: (repository: Repository) => Msg
	readonly onChooseSource?: ((repository: Repository) => Msg) | undefined
	readonly onSwitchToManaged?: ((repository: Repository) => Msg) | undefined
}

// Call: `ProjectWorkspaceTab(h, { status, mutationsEnabled, busyRepositoryKey, ownersByUserId, onCopyPath: (path) => Msg, onRetry: (repository) => Msg, onSkip: ..., onChooseSource?: ..., onSwitchToManaged?: ... })`. The caller runs the clipboard write for `onCopyPath` in a Command.
export const ProjectWorkspaceTab = <Msg>(h: Html.H<Msg>, input: ProjectWorkspaceTabInput<Msg>) => {
	const { status, mutationsEnabled, mutationsDisabledMessage, busyRepositoryKey, ownersByUserId } = input
	return h.div.class('flex h-full min-h-0 min-w-0 flex-col gap-4 overflow-x-hidden overflow-y-auto').children(
		!mutationsEnabled
			? h.p
					.class('border border-border/70 px-3 py-2 text-xs text-muted-foreground')
					.children(
						mutationsDisabledMessage ??
							'Setup status remains visible, but recovery actions are unavailable.',
					)
			: undefined,
		status.materializations.map((materialization) => {
			const hostLabel = materialization.hostName?.trim() || `Host ${materialization.hostId.slice(0, 6)}`
			const owner = ownersByUserId.get(materialization.userId) ?? {
				name: materialization.userId.slice(0, 8),
				initials: '?',
			}
			const repositoryByNodeId = new Map(
				materialization.repositories.map((repository) => [
					projectWorkspaceRepositoryKey(repository),
					repository,
				]),
			)
			const nodes: WorkspaceTreeNode[] = [
				{
					id: 'workspace-root',
					label: withTrailingSlash(materialization.location.filePath),
					kind: 'root',
				},
				...materialization.repositories.map((repository) => ({
					id: projectWorkspaceRepositoryKey(repository),
					label: repositoryDisplayName(repository.status.repositoryIdentity),
					primary: repository.repository.default,
					kind: 'repo' as const,
				})),
			]
			const rawState = JSON.stringify(
				{ workspace: status.workspace, materialization },
				(_key, value) => (typeof value === 'bigint' ? value.toString() : value),
				2,
			)
			const key = `${materialization.userId}:${materialization.hostId}`
			return h.section
				.key(key)
				.attr('aria-label', `Workspace on ${hostLabel}`)
				.class('min-w-0')
				.children(
					h.header
						.class('flex items-center gap-2.5 border border-border/70 bg-muted/30 px-2.5 py-2')
						.children(
							Avatar(h, {
								key,
								props: { src: owner.profilePictureUrl ?? '' },
								view: (avatar) =>
									AvatarRoot(h, avatar, { class: 'size-7 shrink-0 border border-border' })
										.attr('title', owner.name)
										.children(
											AvatarImage(h, avatar, { alt: owner.name }),
											AvatarFallback(h, avatar, { class: 'text-xs' })?.children(owner.initials),
										),
							}),
							Icon(h, 'Monitor', Monitor, { class: 'size-4 shrink-0 text-accent', strokeWidth: 1.5 }),
							h.div
								.class('min-w-0 flex-1')
								.children(
									h.div
										.class('truncate font-mono text-xs font-medium text-foreground')
										.children(hostLabel),
									h.div
										.class('truncate font-mono text-[10px] text-muted-foreground')
										.children(status.workspace.name),
								),
							h.code
								.class('shrink-0 text-xs text-muted-foreground')
								.attr('title', materialization.hostId)
								.children(materialization.hostId.slice(0, 6)),
						),
					h.div.class('ml-[13px] border-l border-border/70 pb-1 pl-3 pt-3').children(
						WorkspaceTabPure(h, {
							key,
							nodes,
							rawState,
							onCopyNode: (node) => input.onCopyPath(node.label.replace(/\/$/, '')),
							renderRepoSuffix: (node) => {
								const repository = repositoryByNodeId.get(node.id)
								return repository ? RepositorySuffix(h, repository) : undefined
							},
							renderRepoDetails: (node) => {
								const repository = repositoryByNodeId.get(node.id)
								if (!repository) {
									return undefined
								}
								const { onChooseSource, onSwitchToManaged } = input
								return RepositoryDetails(h, {
									repository,
									mutationsEnabled,
									busy: busyRepositoryKey === projectWorkspaceRepositoryKey(repository),
									onRetry: input.onRetry(repository),
									onSkip: input.onSkip(repository),
									onChooseSource: onChooseSource?.(repository),
									onSwitchToManaged: onSwitchToManaged?.(repository),
								})
							},
							class: 'h-auto shrink-0',
						}),
					),
				)
		}),
	)
}

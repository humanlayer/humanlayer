import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { TaskWorkspaceSetupForHost } from '@humanlayer/db/tables/task-workspace-setup-for-host'
import type { WorkspaceSetupStage, WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card, CardContent, CardHeader, CardTitle } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Check, Circle, CircleDashed, Clock3, Stethoscope, TriangleAlert } from 'lucide'

const STAGES: WorkspaceSetupStage[] = [
	'setup_requested',
	'preflight',
	'worktree',
	'copy_globs',
	'setup_command',
	'done',
]

type DisplayState = 'success' | 'running' | 'queued' | 'failed' | 'skipped'

type SetupRow = TaskWorkspaceSetupForHost
type SetupRepo = SetupRow['workspace_setup_state']['repos'][number]
type BusyAction = 'retry' | 'skip' | 'updateRepositoryDirectory' | null | undefined

const stateStyles: { readonly [state in DisplayState]: string } = {
	success: 'text-[var(--terminal-success)]',
	running: 'text-[var(--terminal-success)]',
	queued: 'text-muted-foreground',
	failed: 'text-destructive',
	skipped: 'text-amber-500',
}

const stateLabels: { readonly [state in DisplayState]: string } = {
	success: 'Success',
	running: 'Running',
	queued: 'Queued',
	failed: 'Failed',
	skipped: 'Skipped',
}

const stageLabels: { readonly [stage in WorkspaceSetupStage]: string } = {
	setup_requested: 'Queued',
	preflight: 'Preflight',
	worktree: 'Worktree',
	copy_globs: 'Copy files',
	setup_command: 'Setup command',
	done: 'Ready',
}

type OperationStage = 'preflight' | 'worktree' | 'copy_globs' | 'setup_command'

const stageIndex = (stage: WorkspaceSetupStage): number => STAGES.indexOf(stage)

const repoStageState = (
	row: SetupRow,
	localPath: string,
	repoStatus: WorkspaceSetupStage,
	stage: OperationStage,
): DisplayState => {
	const skip = row.workspace_setup_state.acceptedSkips?.some(
		(candidate) => candidate.localPath === localPath && candidate.stage === stage,
	)
	if (skip) {
		return 'skipped'
	}
	if (row.error?.localPath === localPath && row.error.stage === stage) {
		return 'failed'
	}
	if (stageIndex(repoStatus) > stageIndex(stage)) {
		return 'success'
	}
	if (repoStatus === stage) {
		return 'running'
	}
	return 'queued'
}

const repoOperations = (row: SetupRow, repo: SetupRepo, workspaceSpec: WorkspaceSpec | null | undefined) => {
	const error = row.error
	const specRepo = workspaceSpec?.repos.find((candidate) => candidate.localPath === repo.localPath)
	const command =
		repo.setupCommand?.command ??
		specRepo?.setupCommand ??
		(error?.localPath === repo.localPath ? error.command : undefined)
	return [
		{
			stage: 'preflight' as const,
			name: 'Preflight',
			detail: repo.preflight?.resolvedSourceCommit
				? `Source ${repo.preflight.resolvedSourceCommit.slice(0, 7)}`
				: 'Resolve source commit',
		},
		{ stage: 'worktree' as const, name: 'Worktree', detail: repo.worktree?.targetPath ?? 'Create worktree' },
		{
			stage: 'copy_globs' as const,
			name: 'Copy files',
			detail: repo.copyGlobs?.filesCopied?.length ? repo.copyGlobs.filesCopied.join(', ') : 'No files copied',
		},
		{ stage: 'setup_command' as const, name: 'Setup command', detail: command ?? 'No command configured' },
	]
}

const failureDetail = (error: SetupRow['error']): string =>
	`${error?.message}${error?.exitCode !== undefined ? ` - exit ${error.exitCode}` : ''}${error?.stderr ? ` - ${error.stderr}` : ''}`

// Call: `WorkspaceSetupRepoSuffix(h, { row, localPath })`; draws nothing for an unknown repo.
export const WorkspaceSetupRepoSuffix = <Msg>(
	h: Html.H<Msg>,
	input: { readonly row: SetupRow; readonly localPath: string },
) => {
	const { row, localPath } = input
	const repo = row.workspace_setup_state.repos.find((candidate) => candidate.localPath === localPath)
	if (!repo) {
		return null
	}
	const skipped = row.workspace_setup_state.acceptedSkips?.some((candidate) => candidate.localPath === localPath)
	const failed = row.error?.localPath === localPath
	let style = stateStyles.running
	if (failed) {
		style = stateStyles.failed
	} else if (repo.status === 'done') {
		style = stateStyles.success
	} else if (repo.status === 'setup_requested') {
		style = stateStyles.queued
	}
	const root = h.span.class(`flex items-center gap-1 whitespace-nowrap font-mono text-[10px] ${style}`)
	if (failed) {
		return root.children(Icon(h, 'TriangleAlert', TriangleAlert, { class: 'size-3' }), 'Failed')
	}
	if (repo.status === 'done') {
		return root.children(Icon(h, 'Check', Check, { class: 'size-3' }), `Ready${skipped ? ' · skipped' : ''}`)
	}
	if (repo.status === 'setup_requested') {
		return root.children(Icon(h, 'CircleDashed', CircleDashed, { class: 'size-3' }), 'Queued')
	}
	return root.children(
		SyncGridAnimation(h, {
			variant: 'ring',
			synchronized: true,
			size: 'xs',
			class: 'text-[var(--terminal-success)]',
		}),
		`${stageLabels[repo.status]}${skipped ? ' · skipped' : ''}`,
	)
}

const StateIcon = <Msg>(h: Html.H<Msg>, state: DisplayState) => {
	const className = `mt-0.5 size-4 shrink-0 ${stateStyles[state]}`
	if (state === 'success') {
		return Icon(h, 'Check', Check, { class: className })
	}
	if (state === 'failed') {
		return Icon(h, 'TriangleAlert', TriangleAlert, { class: className })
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
		readonly detail?: string | undefined
		readonly state: DisplayState
		readonly children?: View.Input<Msg, unknown> | undefined
		readonly alert?: boolean
	},
) => {
	const { name, detail, state, children, alert = false } = input
	return h.div
		.key(name)
		.attrs({ role: alert ? 'alert' : undefined })
		.class(
			`flex items-start gap-2.5 border-t border-border/50 py-2 first:border-t-0 ${alert ? 'bg-destructive/5' : ''}`,
		)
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
						: null,
					children ?? null,
				),
			h.span
				.class(`shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] ${stateStyles[state]}`)
				.children(stateLabels[state]),
		)
}

interface FailureMessages<Msg> {
	readonly onRetry?: Msg | undefined
	readonly onSkip?: Msg | undefined
	readonly onDiagnose?: Msg | undefined
	readonly onChangeRepositoryDirectory?: Msg | undefined
}

const FailureActions = <Msg>(
	h: Html.H<Msg>,
	input: FailureMessages<Msg> & { readonly canSkip: boolean; readonly busyAction: BusyAction },
) => {
	const { canSkip, busyAction, onRetry, onSkip, onDiagnose, onChangeRepositoryDirectory } = input
	if (
		onRetry === undefined &&
		onSkip === undefined &&
		onDiagnose === undefined &&
		onChangeRepositoryDirectory === undefined
	) {
		return null
	}
	const busy = !!busyAction
	return h.div.class('mt-2 flex flex-wrap gap-1.5').children(
		onRetry !== undefined
			? Button(h, { size: 'sm', class: 'h-7 rounded-none px-2.5 text-xs' })
					.key('retry')
					.on('click', onRetry)
					.disabled(busy)
					.children(busyAction === 'retry' ? 'Retrying...' : 'Retry')
			: null,
		canSkip && onSkip !== undefined
			? Button(h, { size: 'sm', variant: 'outline', class: 'h-7 rounded-none px-2.5 text-xs' })
					.key('skip')
					.on('click', onSkip)
					.disabled(busy)
					.children(busyAction === 'skip' ? 'Skipping...' : 'Skip step')
			: null,
		onChangeRepositoryDirectory !== undefined
			? Button(h, { size: 'sm', variant: 'outline', class: 'h-7 rounded-none px-2.5 text-xs' })
					.key('change')
					.on('click', onChangeRepositoryDirectory)
					.disabled(busy)
					.children('Choose another folder')
			: null,
		onDiagnose !== undefined
			? Button(h, { size: 'sm', variant: 'ghost', class: 'h-7 rounded-none px-2.5 text-xs' })
					.key('diagnose')
					.on('click', onDiagnose)
					.children(Icon(h, 'Stethoscope', Stethoscope, { class: 'mr-1.5 size-3.5' }), 'Diagnose')
			: null,
	)
}

// Messages replace the React callback props: `onRetry` is the message a click on Retry sends.
export interface WorkspaceSetupCardInput<Msg> extends FailureMessages<Msg> {
	readonly row: SetupRow
	readonly hostName?: string | null | undefined
	readonly workspaceSpec?: WorkspaceSpec | null | undefined
	readonly hasSession?: boolean | undefined
	readonly setupBlocksFirstSession?: boolean | undefined
	readonly busyAction?: BusyAction
}

const operationRow = <Msg>(
	h: Html.H<Msg>,
	input: WorkspaceSetupCardInput<Msg>,
	localPath: string,
	operation: { readonly stage: OperationStage; readonly name: string; readonly detail: string },
	state: DisplayState,
) => {
	const { row, busyAction, onRetry, onSkip, onDiagnose, onChangeRepositoryDirectory } = input
	const failed = state === 'failed'
	const skip = row.workspace_setup_state.acceptedSkips?.find(
		(candidate) => candidate.localPath === localPath && candidate.stage === operation.stage,
	)
	const detail = failed ? failureDetail(row.error) : (skip?.errorMessage ?? operation.detail)
	return SetupOperationRow(h, {
		name: operation.name,
		detail,
		state,
		alert: failed,
		children: failed
			? FailureActions(h, {
					canSkip: operation.stage === 'copy_globs' || operation.stage === 'setup_command',
					busyAction,
					onRetry,
					onSkip,
					onDiagnose,
					onChangeRepositoryDirectory:
						operation.stage === 'preflight' ? onChangeRepositoryDirectory : undefined,
				})
			: null,
	})
}

// Call: `WorkspaceSetupRepoDetails(h, { ...cardInput, localPath })`; draws nothing for an unknown repo.
export const WorkspaceSetupRepoDetails = <Msg>(
	h: Html.H<Msg>,
	input: WorkspaceSetupCardInput<Msg> & { readonly localPath: string },
) => {
	const { row, localPath, workspaceSpec } = input
	const repo = row.workspace_setup_state.repos.find((candidate) => candidate.localPath === localPath)
	if (!repo) {
		return null
	}
	const operationStates = repoOperations(row, repo, workspaceSpec).map((operation) => ({
		...operation,
		state: repoStageState(row, localPath, repo.status, operation.stage),
	}))
	const completedSummary = operationStates
		.filter((operation) => operation.state === 'success' || operation.state === 'skipped')
		.map((operation) => {
			if (operation.stage === 'preflight' && repo.preflight?.resolvedSourceCommit) {
				return {
					...operation,
					summary: `${operation.state === 'skipped' ? 'Skipped' : 'Preflight'} ${repo.preflight.resolvedSourceCommit.slice(0, 7)}`,
				}
			}
			if (operation.stage === 'copy_globs') {
				const count = repo.copyGlobs?.filesCopied?.length ?? 0
				return {
					...operation,
					summary:
						operation.state === 'skipped' ? 'Copy skipped' : `${count} ${count === 1 ? 'file' : 'files'}`,
				}
			}
			return {
				...operation,
				summary: operation.state === 'skipped' ? `${operation.name} skipped` : operation.name,
			}
		})
	const activeOperations = operationStates.filter(
		(operation) => operation.state === 'running' || operation.state === 'failed',
	)
	return h.div.class('mt-1.5 ml-5 border-l border-border/60 pl-3').children(
		completedSummary.length > 0
			? h.div.class('flex flex-wrap items-center gap-x-2 gap-y-0.5 py-1 text-[10px]').children(
					completedSummary.map((operation) =>
						h.span
							.key(operation.stage)
							.class(`inline-flex items-center gap-1 ${stateStyles[operation.state]}`)
							.children(
								operation.state === 'skipped'
									? Icon(h, 'Clock3', Clock3, { class: 'size-2.5' })
									: Icon(h, 'Check', Check, { class: 'size-2.5' }),
								operation.summary,
							),
					),
				)
			: null,
		activeOperations.map((operation) => operationRow(h, input, localPath, operation, operation.state)),
	)
}

// Call: `WorkspaceSetupCard(h, { row, hostName, workspaceSpec, hasSession, setupBlocksFirstSession, busyAction, onRetry: ClickedRetry(), ... })`; each `on*` is the message the button sends and its button shows only when given.
export const WorkspaceSetupCard = <Msg>(h: Html.H<Msg>, input: WorkspaceSetupCardInput<Msg>) => {
	const { row, hostName, workspaceSpec, hasSession = false, setupBlocksFirstSession = false } = input
	const error = row.error
	const repos = row.workspace_setup_state.repos
	const noteText = !hasSession
		? 'Workspace setup is running independently. No session has started.'
		: setupBlocksFirstSession
			? 'Sessions wait until every workspace setup step finishes.'
			: 'Sessions can start as soon as all worktrees exist.'

	return Card(h, { class: 'min-w-0 shrink-0 rounded-none border-border/80 bg-card/95 shadow-none' }).children(
		CardHeader(h, { class: 'gap-1.5 px-3 pb-2 pt-3' }).children(
			h.div.class('min-w-0 space-y-1.5').children(
				h.div.class('flex min-w-0 flex-wrap items-center gap-2').children(
					CardTitle(h, { class: 'font-mono text-xs uppercase tracking-[0.12em]' }).children(
						'Workspace setup',
					),
					Badge(h, {
						variant: error ? 'destructive' : 'secondary',
						class: 'rounded-none text-[10px] uppercase',
					}).children(error ? 'Needs attention' : row.status === 'setup_requested' ? 'Queued' : 'Converging'),
				),
				h.div.class('min-w-0 font-mono text-[10px] text-muted-foreground').children(
					h.div
						.class('truncate')
						.attrs({ title: hostName ?? row.host_id })
						.children(
							`${repos.length} ${repos.length === 1 ? 'repo' : 'repos'} - ${hostName ?? row.host_id}`,
						),
					workspaceSpec?.workspaceBaseDirectory
						? h.div
								.class('truncate')
								.attrs({ title: workspaceSpec.workspaceBaseDirectory })
								.children(workspaceSpec.workspaceBaseDirectory)
						: null,
				),
			),
		),
		CardContent(h, { class: 'min-w-0 px-3 pb-3' }).children(
			h.div.class('space-y-3').children(
				repos.map((repo) =>
					h.section
						.key(repo.localPath)
						.attrs({ 'aria-label': `${repo.localPath} setup` })
						.children(
							h.div
								.class('border-b border-border/70 pb-1 font-mono text-xs text-foreground')
								.children(repo.localPath),
							repoOperations(row, repo, workspaceSpec).map((operation) =>
								operationRow(
									h,
									input,
									repo.localPath,
									operation,
									repoStageState(row, repo.localPath, repo.status, operation.stage),
								),
							),
						),
				),
			),
			h.div
				.class(
					`mt-2 flex items-start gap-2 border px-2.5 py-2 text-[11px] ${setupBlocksFirstSession ? 'border-amber-500/40 text-amber-500' : 'border-accent/40 text-accent'}`,
				)
				.children(Icon(h, 'Circle', Circle, { class: 'mt-0.5 size-2.5 shrink-0 fill-current' }), noteText),
		),
	)
}

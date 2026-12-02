import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Task } from '@humanlayer/db/tables/tasks'
import { deriveRepositoryPlacement, normalizePortablePath } from '@humanlayer/db/utils/repository-directory'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { TriangleAlert } from 'lucide'

import type { TaskWorkspaceSetupRow, TaskWorkspaceSetupView } from '@/hooks/live-queries/useTaskWorkspaceSetup.ui'
import { signedInTaskPermissionsStream } from '@/hooks/useTaskPermissions.ui'
import { hostViewsStream } from '@/minimalist/lib/data.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import { ActionState, canRunAction, idleAction, RunAction, startedAction } from '@/minimalist/lib/use-action.ui'
import { taskSetupActions } from '@/minimalist/lib/workspace-setup.ui'

export function initialDirectory(row: TaskWorkspaceSetupRow): string {
	const spec = row.resolved_workspace_spec
	if (!spec) return ''
	try {
		return spec.repos.length === 1 ? spec.directory : deriveRepositoryPlacement(spec).repositoryDirectory
	} catch {
		return ''
	}
}

export const STAGES: Record<TaskWorkspaceSetupRow['status'], string> = {
	setup_requested: 'Waiting for the host',
	preflight: 'Preparing repositories',
	worktree: 'Creating worktrees',
	copy_globs: 'Copying files',
	setup_command: 'Running the setup command',
	done: 'Your workspace is ready',
}

export const FAILURES: Record<TaskWorkspaceSetupRow['status'], string> = {
	setup_requested: 'Could not start workspace setup',
	preflight: 'Could not prepare the repository',
	worktree: 'Could not create the worktree',
	copy_globs: 'Could not copy files',
	setup_command: 'The setup command failed',
	done: 'Could not finish workspace setup',
}

const RETRY_FAILURE = 'Could not retry workspace setup. Check the setup status and try again.'
const SKIP_FAILURE = 'Could not skip this step. Check the setup status and try again.'
const LOCATION_FAILURE = 'Could not update the repository location. Check the setup status and try again.'

// What `normalizePortablePath` makes of the text, or nothing while it is not a valid path: the input stays editable.
const normalizedDirectory = (directory: string): string => {
	try {
		return directory.trim() ? normalizePortablePath(directory) : ''
	} catch {
		return ''
	}
}

const sameStrings = (left: readonly string[], right: readonly string[]) =>
	left.length === right.length && left.every((value, index) => value === right[index])

// `ref={focusDirectory}` on the location field.
const FocusRepositoryLocation = Mount.make('FocusRepositoryLocation', {}, (node: HTMLInputElement) =>
	Effect.sync(() => node.focus()).pipe(Effect.as(Component.noop)),
)

const TaskSetupRowProps = Schema.Struct({
	row: opaque<TaskWorkspaceSetupRow>(),
	task: opaque<Task>(),
	hostName: Schema.String,
	waitingForWorkspace: Schema.Boolean,
})

const TaskSetupRowModel = Schema.Struct({
	canEditTask: Schema.Boolean,
	// The hosts of this computer's user, which may move a repository.
	ownHostIds: Schema.Array(Schema.String),
	// Keep the row version from when editing began, so a newer sync cannot silently replace it.
	editing: Schema.NullOr(Schema.Struct({ row: opaque<TaskWorkspaceSetupRow>(), directory: Schema.String })),
	action: ActionState,
})

const TaskSetupRowMessage = UiSchema.TaggedEnum({
	ChangedCanEditTask: { canEditTask: Schema.Boolean },
	ChangedOwnHosts: { hostIds: Schema.Array(Schema.String) },
	ClickedRetry: {},
	ClickedSkip: {},
	ClickedChangeLocation: {},
	UpdatedDirectory: { directory: Schema.String },
	SubmittedLocation: {},
	ClickedCancelLocation: {},
	SettledRetry: { ok: Schema.Boolean },
	SettledSkip: { ok: Schema.Boolean },
	SettledUpdateLocation: { ok: Schema.Boolean },
})
type TaskSetupRowMessage = typeof TaskSetupRowMessage.Type

type SetupError = NonNullable<TaskWorkspaceSetupRow['error']>

// The identifiers every recovery action sends.
const recoveryInput = (row: TaskWorkspaceSetupRow, error: SetupError) => ({
	rowId: row.id,
	taskId: row.task_id,
	hostId: row.host_id,
	localPath: error.localPath,
	stage: error.stage,
})

// The stage a failed row may be asked to skip.
const skippableStage = (error: SetupError) =>
	error.stage === 'copy_globs' || error.stage === 'setup_command' ? error.stage : null

const repositoryLocation = (
	h: Html.H<TaskSetupRowMessage>,
	input: {
		readonly id: string
		readonly directory: string
		readonly singleRepository: boolean
		readonly disabled: boolean
	},
) =>
	h.form
		.key('location')
		.on('submit', () => TaskSetupRowMessage.SubmittedLocation(), { preventDefault: 'always' })
		.children(
			h.label
				.attrs({ for: input.id })
				.children(input.singleRepository ? 'Repository directory' : 'Directory containing repositories'),
			h.input
				.attrs({ id: input.id })
				.class('sinput')
				.value(input.directory)
				.disabled(input.disabled)
				.on('input', ({ value }) => TaskSetupRowMessage.UpdatedDirectory({ directory: value }))
				.onMount(FocusRepositoryLocation()),
			h.div.class('acts').children(
				h.button
					.attrs({ type: 'submit' })
					.class('btn primary')
					.disabled(input.disabled || !normalizedDirectory(input.directory))
					.children('Use this location'),
				h.button
					.attrs({ type: 'button' })
					.class('btn')
					.disabled(input.disabled)
					.on('click', TaskSetupRowMessage.ClickedCancelLocation())
					.children('Cancel'),
			),
		)

type RowUpdate = Component.Update<
	typeof TaskSetupRowModel.Type,
	TaskSetupRowMessage,
	never,
	typeof TaskSetupRowProps.Type
>

const settle = ($: RowUpdate, ok: boolean, failure: string) => {
	const settled = $.evolve({ action: idleAction })
	return ok ? settled : settled.send(UiProvider, UiStateMessage.ShowedToast({ text: failure }))
}

/** One host's setup row of a task: where setup is, or what failed and how to retry, skip, or move the repository. */
const TaskSetupRow = Html.component({
	name: 'TaskSetupRow',
	props: TaskSetupRowProps,
	model: TaskSetupRowModel,
	message: TaskSetupRowMessage,
	restore: false,
}).make({
	init: () => ({ canEditTask: false, ownHostIds: [], editing: null, action: idleAction }),
	update: {
		ChangedCanEditTask: ($, { canEditTask }) => $.evolve({ canEditTask }),
		ChangedOwnHosts: ($, { hostIds }) => $.evolve({ ownHostIds: hostIds }),
		ClickedRetry: ($) => {
			const { row } = $.props
			if (!row.error || !canRunAction($.model.action)) {
				return $.model
			}
			const input = recoveryInput(row, row.error)
			return $.evolve({ action: startedAction }).run(
				RunAction.make({ action: () => taskSetupActions().retry(input).isPersisted.promise }).pipe(
					Command.map((ok) => TaskSetupRowMessage.SettledRetry({ ok })),
				),
			)
		},
		ClickedSkip: ($) => {
			const { row } = $.props
			const stage = row.error ? skippableStage(row.error) : null
			if (!row.error || !stage || !canRunAction($.model.action)) {
				return $.model
			}
			const input = { ...recoveryInput(row, row.error), stage }
			return $.evolve({ action: startedAction }).run(
				RunAction.make({ action: () => taskSetupActions().skip(input).isPersisted.promise }).pipe(
					Command.map((ok) => TaskSetupRowMessage.SettledSkip({ ok })),
				),
			)
		},
		ClickedChangeLocation: ($) =>
			$.evolve({ editing: { row: $.props.row, directory: initialDirectory($.props.row) } }),
		UpdatedDirectory: ($, { directory }) =>
			$.evolve({ editing: (editing) => (editing === null ? null : { row: editing.row, directory }) }),
		SubmittedLocation: ($) => {
			const { editing, action } = $.model
			const repositoryDirectory = editing ? normalizedDirectory(editing.directory) : ''
			if (!editing || !repositoryDirectory || !canRunAction(action)) {
				return $.model
			}
			return $.evolve({ action: startedAction }).run(
				RunAction.make({
					action: () =>
						taskSetupActions().updateRepositoryDirectory({
							rowId: editing.row.id,
							taskId: editing.row.task_id,
							hostId: editing.row.host_id,
							repositoryDirectory,
							expectedUpdatedAt: editing.row.updated_at.toString(),
						}).isPersisted.promise,
				}).pipe(Command.map((ok) => TaskSetupRowMessage.SettledUpdateLocation({ ok }))),
			)
		},
		ClickedCancelLocation: ($) => $.evolve({ editing: null }),
		SettledRetry: ($, { ok }) => settle($, ok, RETRY_FAILURE),
		SettledSkip: ($, { ok }) => settle($, ok, SKIP_FAILURE),
		SettledUpdateLocation: ($, { ok }) => {
			const settled = settle($, ok, LOCATION_FAILURE)
			return ok ? settled.evolve({ editing: null }) : settled
		},
	},
	subscriptions: ({ props }) => [
		Subscription.make('task-permissions', [props.task.id, props.task.resource_owner_user_id], ([id, ownerId]) =>
			signedInTaskPermissionsStream({ id, resource_owner_user_id: ownerId }).pipe(
				Stream.map(({ permissions }) =>
					TaskSetupRowMessage.ChangedCanEditTask({ canEditTask: permissions.canEditTask }),
				),
			),
		),
		Subscription.make(
			'own-hosts',
			hostViewsStream().pipe(
				Stream.map(({ hosts }) => hosts.map((entry) => entry.host.host_id)),
				Stream.changesWith(sameStrings),
				Stream.map((hostIds) => TaskSetupRowMessage.ChangedOwnHosts({ hostIds })),
			),
		),
	],
	view: (h, model) => {
		const { row, task, hostName, waitingForWorkspace } = h.props
		const { canEditTask, ownHostIds, editing, action } = model
		const { error } = row
		if (!error) {
			return h.div
				.class('worked setup flush')
				.attrs({ role: 'status' })
				.children(
					row.status !== 'done' ? h.span.class('spin') : null,
					STAGES[row.status],
					h.span.class('muted').children(hostName),
				)
		}
		const detail = [
			error.command,
			error.stderr?.trim() || error.message,
			error.exitCode === undefined ? null : `exit ${error.exitCode}`,
		]
			.filter(Boolean)
			.join('\n')
		const canChangeDirectory = canEditTask && Boolean(task.workspace_spec) && ownHostIds.includes(row.host_id)
		const skipStage = skippableStage(error)
		const recovery = canEditTask
			? [
					h.div.key('hint').class('d').children('Fix the problem above, then retry.'),
					h.div
						.key('actions')
						.class('acts')
						.children(
							h.button
								.attrs({ type: 'button' })
								.class('btn primary')
								.disabled(action.pending)
								.on('click', TaskSetupRowMessage.ClickedRetry())
								.children('Retry'),
							skipStage
								? h.button
										.key('skip')
										.attrs({ type: 'button' })
										.class('btn')
										.disabled(action.pending)
										.on('click', TaskSetupRowMessage.ClickedSkip())
										.children('Skip this step')
								: null,
							canChangeDirectory
								? h.button
										.key('change')
										.attrs({ type: 'button' })
										.class('btn')
										.disabled(action.pending)
										.on('click', TaskSetupRowMessage.ClickedChangeLocation())
										.children('Change repository location')
								: null,
						),
					canChangeDirectory && editing
						? repositoryLocation(h, {
								id: h.id('location'),
								directory: editing.directory,
								singleRepository: task.workspace_spec?.repos.length === 1,
								disabled: action.pending,
							})
						: null,
				]
			: [
					h.div
						.key('read-only')
						.class('d')
						.children('Only members with edit access to this task can retry setup.'),
				]
		return h.div
			.class('notice fail')
			.attrs({ role: 'alert' })
			.children(
				Icon(h, 'TriangleAlert', TriangleAlert, { class: 'i sm', strokeWidth: 1.6 }),
				h.div
					.class('body')
					.children(
						h.b.children(FAILURES[error.stage]),
						h.div.class('d').children(`${hostName} · ${error.localPath}`),
						waitingForWorkspace ? h.div.class('d').children('The agent has not started.') : null,
						h.pre.class('log').children(detail),
						...recovery,
					),
			)
	},
})

/**
 * The host-scoped task setup rows use their own actions, not project workspace actions. A function, since the React
 * component returned the rows as siblings: spread what it returns into the parent's `.children(...)`:
 *   ...TaskWorkspaceSetup(h, { task, setup, waitingForWorkspace })
 * Each row reads its own permissions and hosts, and shows a failed action's toast through `UiProvider`.
 */
export const TaskWorkspaceSetup = <Msg>(
	h: Html.H<Msg>,
	input: { readonly task: Task; readonly setup: TaskWorkspaceSetupView; readonly waitingForWorkspace: boolean },
) => {
	const { task, setup, waitingForWorkspace } = input
	if (setup.rows.length === 0) {
		return [
			h.div
				.class('worked setup flush')
				.attrs({ role: 'status' })
				.children(h.span.class('spin'), 'Waiting for the host'),
		]
	}
	return setup.rows.map((row) =>
		TaskSetupRow(h, {
			key: row.id,
			props: {
				row,
				task,
				hostName: setup.hosts.find((entry) => entry.hostId === row.host_id)?.hostName ?? row.host_id,
				waitingForWorkspace,
			},
		}),
	)
}

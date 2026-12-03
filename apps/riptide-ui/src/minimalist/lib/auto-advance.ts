import type { Task } from '@humanlayer/db/tables/tasks'
import type { TaskAutoAdvanceFlags } from '@humanlayer/schemas/effect/taskconfiguration'
import { readBridge } from '@humanlayer/ui/runtime/bridge'
import { Data, Effect, Stream } from 'effect'

import { SyncBridge } from '@/app/bridge-keys'
import { readApi } from '@/app/query'
import { signedInTaskPermissionsStream } from '@/hooks/useTaskPermissions'
import {
	type TaskUserSettingsRow,
	taskSettingsActionsOf,
	taskSettingsOf,
	taskUserSettingsStream,
} from '@/hooks/useTaskSettings'
import { projectTaskAutoAdvanceFlags } from '@/modules/launcher-v3/launcher-v3-workflow'

import { taskRowStream } from './data'

type Flag = keyof TaskAutoAdvanceFlags

export const HAND_OFFS: Record<Flag, (prd: boolean) => string> = {
	autoAdvanceQuestionsToResearch: () => 'questions → research',
	autoAdvanceResearchToDesign: (prd) => (prd ? 'research → PRD' : 'research → design'),
	autoAdvancePlanToWorktree: () => 'plan → worktree',
	autoAdvanceWorktreeToImplementation: () => 'worktree → implementation',
	autoAdvanceImplementationToPr: () => 'implementation → PR',
}

/**
 * The hand-offs the task's workflow runs through, by the same rule the standard launcher uses for
 * its one auto-advance switch: questions → research → design (or PRD), and the worktree when it is
 * set up later, for guided workflows; implementation → PR for small and freeform ones.
 */
export function autoAdvanceFlags(task: Pick<Task, 'workflow_type' | 'worktree_timing'>): Flag[] {
	// Older tasks say `rpi`; the launcher now calls the same guided workflow `outline_only`.
	const workflowType = task.workflow_type === 'rpi' ? 'outline_only' : task.workflow_type
	const flags = projectTaskAutoAdvanceFlags({ workflowType, autoAdvance: true }, task.worktree_timing)
	return (Object.keys(flags) as Flag[]).filter((flag) => flags[flag])
}

// `useTaskAutoAdvance(taskId)`: what the hook read, as one value a Model holds (schema: `opaque<AutoAdvanceRead>()`,
// starting at `noAutoAdvanceRead`). `autoAdvanceOf(read)` is the hook's `{ available, on }`, and `toggleAutoAdvance(read)` its
// `toggle`, for a Command body. Key the Subscription on `[taskId ?? null]`:
//   Subscription.make('auto-advance', [taskId], ([taskId]) =>
//     taskAutoAdvanceStream(taskId).pipe(Stream.map((read) => Message.ChangedAutoAdvance({ read }))))
export interface AutoAdvanceRead {
	readonly task: Task | null
	readonly userId: string | undefined
	readonly userSettings: TaskUserSettingsRow | undefined
	readonly canEditTask: boolean
}

export const noAutoAdvanceRead: AutoAdvanceRead = {
	task: null,
	userId: undefined,
	userSettings: undefined,
	canEditTask: false,
}

export const taskAutoAdvanceStream = (taskId: string | null | undefined): Stream.Stream<AutoAdvanceRead> =>
	taskRowStream(taskId).pipe(
		Stream.map((read) => read.data?.[0] ?? null),
		Stream.changesWith((left, right) => Object.is(left, right)),
		Stream.switchMap((task) =>
			signedInTaskPermissionsStream(task ?? undefined).pipe(
				Stream.switchMap(({ userId, permissions }) =>
					taskUserSettingsStream(task?.id, userId).pipe(
						Stream.map(
							(settings): AutoAdvanceRead => ({
								task,
								userId,
								userSettings: settings.data?.[0],
								canEditTask: permissions.canEditTask,
							}),
						),
					),
				),
			),
		),
	)

export const autoAdvanceOf = (read: AutoAdvanceRead) => {
	const { task, userId, userSettings, canEditTask } = read
	const flags = task ? autoAdvanceFlags(task) : []
	const { settings } = taskSettingsOf(task ?? undefined, userId, userSettings)
	return {
		available: Boolean(task) && flags.length > 0 && canEditTask,
		on: flags.length > 0 && flags.every((flag) => settings[flag]),
	}
}

// The hook's `toggle`: sets every hand-off of the task's workflow to the opposite of `on`, optimistically. It resolves when
// the change is saved and fails when it is not.
// What the save rejected with.
export class AutoAdvanceError extends Data.TaggedError('AutoAdvanceError')<{ readonly cause: unknown }> {}

export const toggleAutoAdvance = (read: AutoAdvanceRead): Effect.Effect<void, AutoAdvanceError> =>
	Effect.suspend(() => {
		const { task, userId, userSettings } = read
		const flags = task ? autoAdvanceFlags(task) : []
		if (!task || flags.length === 0) {
			return Effect.void
		}
		const sync = readBridge(SyncBridge)
		if (sync === null) {
			return Effect.die(new Error('useSync must be used within a SyncProvider'))
		}
		const next = !autoAdvanceOf(read).on
		const { updateAutoAdvance } = taskSettingsActionsOf({
			task,
			userId,
			userSettings,
			taskUserSettingsCollection: sync.taskUserSettingsCollection,
			tasksCollection: sync.tasksCollection,
			api: { tasks: readApi().client.tasks },
		})
		const transaction = updateAutoAdvance({
			taskId: task.id,
			...Object.fromEntries(flags.map((flag) => [flag, next])),
		})
		return Effect.tryPromise({
			try: () => transaction.isPersisted.promise,
			catch: (cause) => new AutoAdvanceError({ cause }),
		})
	})

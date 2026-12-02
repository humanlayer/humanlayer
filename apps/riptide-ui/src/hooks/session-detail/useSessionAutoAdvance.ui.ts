import { PHASE_LABEL_TO_ITERATE_SLASH_COMMAND } from '@humanlayer/ui/constants/rpi-skills'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Data, Effect, Option, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { readApi } from '@/effect-ui/query.ui'
import { navigate } from '@/effect-ui/router.ui'
import { taskSettingsActionsOf, type taskSettingsOf, type TaskUserSettingsRow } from '@/hooks/useTaskSettings.ui'
import { captureException } from '@/integrations/sentry/sentry'
import {
	AUTO_ADVANCE_FIELD_TO_SETTINGS_KEY,
	AUTO_ADVANCE_TRANSITIONS,
	findAutoAdvanceSourceLabel,
} from '@/lib/auto-advance-policy'
import { ITERATE_DIALOG_SILENCED_KEY } from '@/lib/preferences'

import type { SessionDetailSession } from './useSessionDetailData.ui'

const ITERABLE_PHASE_LABELS = [
	'rpi:research-questions',
	'rpi:research',
	'rpi:design',
	'rpi:design-prd',
	'rpi:design-tdd',
	'rpi:structure',
	'rpi:plan',
	'rpi:implementation',
] as const
const IterablePhaseLabel = Schema.Literals(ITERABLE_PHASE_LABELS)
const IterableSessionLabel = Schema.Struct({ name: IterablePhaseLabel })

export function findIterablePhaseLabel(labels: unknown): typeof IterablePhaseLabel.Type | undefined {
	if (!Array.isArray(labels)) return undefined
	for (const label of labels) {
		const parsed = Option.getOrUndefined(Schema.decodeUnknownOption(IterableSessionLabel)(label))
		if (parsed) return parsed.name
	}
	return undefined
}

class AutoAdvancePersistError extends Data.TaggedError('AutoAdvancePersistError')<{ readonly cause: unknown }> {}

type DraftSearch = (typeof import('@/routes/_app/sessions/draft').Route)['types']['fullSearchSchema']

// `useSessionAutoAdvance({ session, userId, continueEditorRef })` as one live-query Stream, pure steps for `view` and
// three Command bodies. The owner's Model holds `taskRead: opaque<LiveQueryRead<...>>()` (initial `noLiveQueryRead()`),
// `userSettingsRead` (`taskUserSettingsStream`, `@/hooks/useTaskSettings.ui`), `iterateDialogOpen: boolean` (the hook's
// `useState`, initially `false`) and `iterateDialogSilenced: boolean` (`iterateDialogSilencedStream`).
//   Subscription.make('autoAdvanceTask', [taskId ?? null], ([taskId]) =>
//     autoAdvanceTaskStream(taskId ?? undefined).pipe(Stream.map((read) => Message.ChangedTask({ read }))))
// In `view`: `currentTask = taskRead.data?.[0]`, `settings = taskSettingsOf(currentTask, userId, userSettingsRead.data?.[0])`,
// then `terminalWorkingDirectoryOf`, `autoAdvanceConfigOf`, `isAutoAdvanceEnabledOf` and `iterateSlashCommandOf`.

// The session's task with its auto-advance flags, as a live-query Stream; no read while the session has no task.
export const autoAdvanceTaskStream = (taskId: string | null | undefined) =>
	syncLiveQueryStream((q, { tasksCollection }) =>
		taskId
			? q
					.from({ tasks: tasksCollection })
					.where(({ tasks }) => eq(tasks.id, taskId))
					.select(({ tasks }) => ({
						id: tasks.id,
						slug: tasks.slug,
						organization_id: tasks.organization_id,
						resource_owner_user_id: tasks.resource_owner_user_id,
						ticket_id: tasks.ticket_id,
						ticket_url: tasks.ticket_url,
						default_working_directory: tasks.default_working_directory,
						workflow_type: tasks.workflow_type,
						worktree_timing: tasks.worktree_timing,
						auto_advance_questions_to_research: tasks.auto_advance_questions_to_research,
						auto_advance_research_to_design: tasks.auto_advance_research_to_design,
						auto_advance_plan_to_worktree: tasks.auto_advance_plan_to_worktree,
						auto_advance_worktree_to_implementation: tasks.auto_advance_worktree_to_implementation,
						auto_advance_implementation_to_pr: tasks.auto_advance_implementation_to_pr,
						slack_notifications_muted: tasks.slack_notifications_muted,
					}))
			: undefined,
	)

export type AutoAdvanceTask = NonNullable<Stream.Success<ReturnType<typeof autoAdvanceTaskStream>>['data']>[number]

// Resolve terminal working directory for task-bound sessions:
// - Owner: use task.default_working_directory
// - Non-owner: use task_user_settings.working_directory
// - Standalone session (no task): use session.working_directory
export const terminalWorkingDirectoryOf = (input: {
	readonly session: SessionDetailSession | undefined
	readonly currentTask: AutoAdvanceTask | undefined
	readonly isTaskOwner: boolean
	readonly userWorkingDirectory: string | null
}): string | null => {
	const { session, currentTask, isTaskOwner, userWorkingDirectory } = input
	if (!session?.task_id || !currentTask) {
		return session?.working_directory ?? null
	}
	if (isTaskOwner) {
		return currentTask.default_working_directory ?? null
	}
	return userWorkingDirectory
}

// Auto-advance: show toggle when session has a recognized RPI label.
export const autoAdvanceConfigOf = (
	session: SessionDetailSession | undefined,
	currentTask: AutoAdvanceTask | undefined,
) => {
	if (!session?.task_id) {
		return { show: false, field: null, nextStepName: null, targetLabel: null }
	}
	const sourceLabel = findAutoAdvanceSourceLabel(session.labels)
	if (!sourceLabel) {
		return { show: false, field: null, nextStepName: null, targetLabel: null }
	}
	const transition = AUTO_ADVANCE_TRANSITIONS[sourceLabel]
	if (sourceLabel === 'rpi:research' && currentTask?.workflow_type === 'prd_tdd') {
		return {
			show: transition.field !== null,
			...transition,
			nextStepName: 'Product Requirements Document',
			targetLabel: 'rpi:design-prd',
		}
	}
	return {
		show: transition.field !== null,
		...transition,
		nextStepName: `${transition.nextStepName} session`,
	}
}

type AutoAdvanceConfig = ReturnType<typeof autoAdvanceConfigOf>
type TaskSettingsValues = ReturnType<typeof taskSettingsOf>['settings']

// Whether auto-advance is currently enabled for this session's transition; `taskSettings` is `taskSettingsOf(...).settings`.
export const isAutoAdvanceEnabledOf = (config: AutoAdvanceConfig, taskSettings: TaskSettingsValues): boolean => {
	if (!config.field) {
		return false
	}
	return !!taskSettings[AUTO_ADVANCE_FIELD_TO_SETTINGS_KEY[config.field]]
}

// Iterate-in-new-session: the iterate slash command for the current workflow phase.
export const iterateSlashCommandOf = (session: SessionDetailSession | undefined) => {
	if (!session?.task_id) {
		return null
	}
	const phaseLabel = findIterablePhaseLabel(session.labels)
	return phaseLabel ? (PHASE_LABEL_TO_ITERATE_SLASH_COMMAND[phaseLabel] ?? null) : null
}

// `handleAutoAdvanceToggle`: a Command body. Pass the values `view` computed; it flips the flag the config names
// through the optimistic action, and on failure shows the toast and reports the error.
export const toggleAutoAdvanceEffect = (input: {
	readonly session: SessionDetailSession | undefined
	readonly currentTask: AutoAdvanceTask | undefined
	readonly config: AutoAdvanceConfig
	readonly taskSettings: TaskSettingsValues
	readonly userId: string | undefined
	readonly userSettings: TaskUserSettingsRow | undefined
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { session, currentTask, config, taskSettings, userId, userSettings } = input
		const sync = readBridge(SyncBridge)
		if (!currentTask || !config.field || sync === null) {
			return Effect.void
		}
		const settingsKey = AUTO_ADVANCE_FIELD_TO_SETTINGS_KEY[config.field]
		const newValue = !taskSettings[settingsKey]
		const { updateAutoAdvance } = taskSettingsActionsOf({
			task: currentTask,
			userId,
			userSettings,
			taskUserSettingsCollection: sync.taskUserSettingsCollection,
			tasksCollection: sync.tasksCollection,
			api: { tasks: readApi().client.tasks },
		})
		const update: Parameters<typeof updateAutoAdvance>[0] = { taskId: currentTask.id, [settingsKey]: newValue }
		const transaction = updateAutoAdvance(update)
		return Effect.tryPromise({
			try: () => transaction.isPersisted.promise,
			catch: (cause) => new AutoAdvancePersistError({ cause }),
		}).pipe(
			Effect.matchEffect({
				onFailure: (error) =>
					Effect.sync(() => {
						toast.error('Failed to update auto-advance settings')
						captureException(error.cause, {
							extra: { action: 'updateAutoAdvance', sessionId: session?.id, taskId: currentTask.id },
						})
					}),
				onSuccess: () => Effect.void,
			}),
		)
	})

// `useLocalStorage<boolean>(ITERATE_DIALOG_SILENCED_KEY, false)`: the stored flag, and a window `storage` event tells every reader.
const readIterateDialogSilenced = (): boolean => {
	const raw = window.localStorage.getItem(ITERATE_DIALOG_SILENCED_KEY)
	if (raw === null) {
		return false
	}
	try {
		const parsed: unknown = JSON.parse(raw)
		return typeof parsed === 'boolean' ? parsed : false
	} catch {
		return false
	}
}

export const iterateDialogSilencedStream = (): Stream.Stream<boolean> =>
	storeStream({
		subscribe: (changed) => {
			window.addEventListener('storage', changed)
			return () => window.removeEventListener('storage', changed)
		},
		read: readIterateDialogSilenced,
	}).pipe(Stream.changes)

// `setIterateDialogSilenced(value)`: a Command body.
export const setIterateDialogSilenced = (value: boolean): Effect.Effect<void> =>
	Effect.sync(() => {
		const stringified = JSON.stringify(value)
		window.localStorage.setItem(ITERATE_DIALOG_SILENCED_KEY, stringified)
		window.dispatchEvent(new StorageEvent('storage', { key: ITERATE_DIALOG_SILENCED_KEY, newValue: stringified }))
	})

// `handleIterateInNewSession`: what to do with the click. 'open-dialog' means set `iterateDialogOpen` in the Model;
// 'navigate' means run `navigateToIterateDraftEffect`.
export const iterateRequestOf = (input: {
	readonly iterateSlashCommand: string | null
	readonly session: SessionDetailSession | undefined
	readonly iterateDialogSilenced: boolean
}): 'ignore' | 'navigate' | 'open-dialog' => {
	if (!input.iterateSlashCommand || !input.session) {
		return 'ignore'
	}
	return input.iterateDialogSilenced ? 'navigate' : 'open-dialog'
}

// `navigateToIterateDraft` (also `handleIterateConfirm`): a Command body. `readPendingText` is the editor's
// `editor?.getText()` the hook read from `continueEditorRef`; it is called when the Command runs.
export const navigateToIterateDraftEffect = (input: {
	readonly iterateSlashCommand: string | null
	readonly session: SessionDetailSession | undefined
	readonly readPendingText: () => string | undefined
}): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { iterateSlashCommand, session } = input
		if (!iterateSlashCommand || !session) {
			return Effect.void
		}
		// Pull any unsent message from the editor into the draft launcher prompt
		const pendingText = input.readPendingText()?.trim()
		const search: DraftSearch = {
			slashCommand: iterateSlashCommand,
			taskId: session.task_id ?? undefined,
			workingDirectory: session.working_directory ?? undefined,
			updateTaskDir: true,
		}
		if (session.permissions_mode) {
			search.permissionsMode = session.permissions_mode
		}
		if (pendingText) {
			search.prompt = pendingText
		}
		return navigate({ to: '/sessions/draft', search })
	})

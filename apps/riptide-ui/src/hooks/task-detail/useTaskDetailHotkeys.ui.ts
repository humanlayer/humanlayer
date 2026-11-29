import { Data, Effect, Stream } from 'effect'

import { focusMainAndReleaseSpatialDomFocus } from '@/components/keyboard-focus-transfer'
import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import {
	archiveAdoptionHotkeyStream,
	archiveFallbackEnabled,
	archiveHotkeyStream,
} from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useHoverCardStore } from '@/hooks/stores/hoverCardStore'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import { copyTaskDeepLink } from '@/utils/sharing-links'

// `useTaskDetailHotkeys(...)` as one Stream of presses plus the Commands the presses run. The page keeps what the hook read
// from stores in its Model (`hasFocusedSession` from `zustandStream(useFocusStore, (s) => s.focusedSessionId !== null)`,
// `hasActiveCommentHoverCard` from `zustandStream(useHoverCardStore, (s) => s.activeGutterInfo !== null)` and the archive
// binding from `archiveBindingStream()`), and declares one Subscription keyed on every primitive in the input:
//   Subscription.make('task-detail-hotkeys', [from ?? null, taskId, canEditTask, canCreateSession, editingSessionId,
//     hasFocusedSession, hasActiveCommentHoverCard, isFullscreen, selectedArtifactId, selectedArtifactDeleted, archiveBinding],
//     (deps) => taskDetailHotkeyStream({ ... }).pipe(Stream.map(toMessage)))
// Each press is a `TaskDetailHotkeyPress` the page's `update` switches on:
//   CreateSession  -> `handleCreateSession`
//   CreateTask     -> `navigate({ to: '/tasks/new' })` (the stream already stopped the event, as the callback did)
//   ArchiveTask    -> `onArchiveTask`;  ArchiveAdoption -> `showArchiveAdoptionToastEffect`
//   RenameSessionOrTask -> `taskDetailRenameTarget(...)`: start editing that session, or `taskSummaryRef.current?.startEditName()`
//   EditDirectory  -> `taskSummaryRef.current?.startEditDirectory()`
//   CopyPrimaryUrl -> `copyTaskDeepLinkEffect(taskId)`
//   Escape         -> `runTaskDetailEscapeEffect(step, from)`, and for the steps it leaves to the page: `CloseFullscreen` ->
//                     `closeFullscreen`, `CloseArtifactPanel` -> `handleArtifactPanelClose`, `CancelSessionEdit` -> `setEditingSessionId(null)`.
// The page's refs (`taskSummaryRef`) are read through `isTaskSummaryEditing` at the moment of the press, as the callback did.

export type TaskDetailEscapeStep = Data.TaggedEnum<{
	HideCommentHoverCard: {}
	CloseFullscreen: {}
	ReleaseSpatialFocusFromArtifact: {}
	CloseArtifactPanel: {}
	LeftToTaskSummary: {}
	CancelSessionEdit: {}
	ClearFocusedSession: {}
	FocusMain: {}
	BlurActiveElement: {}
	GoBack: {}
}>

export const TaskDetailEscapeStep = Data.taggedEnum<TaskDetailEscapeStep>()

export type TaskDetailHotkeyPress = Data.TaggedEnum<{
	CreateSession: {}
	CreateTask: {}
	ArchiveTask: {}
	ArchiveAdoption: {}
	RenameSessionOrTask: { readonly focusedSessionId: string | null }
	EditDirectory: {}
	CopyPrimaryUrl: {}
	Escape: { readonly step: TaskDetailEscapeStep }
}>

export const TaskDetailHotkeyPress = Data.taggedEnum<TaskDetailHotkeyPress>()

export interface TaskDetailHotkeyInput {
	readonly taskId: string
	readonly canEditTask: boolean
	readonly canCreateSession: boolean
	readonly editingSessionId: string | null
	readonly hasFocusedSession: boolean
	readonly hasActiveCommentHoverCard: boolean
	readonly isFullscreen: boolean
	readonly selectedArtifactId: string | null
	readonly selectedArtifactDeleted: boolean
	readonly archiveBinding: ArchiveKeybinding
	// `taskSummaryRef.current?.isEditing`, read when Escape is pressed.
	readonly isTaskSummaryEditing: () => boolean
}

const SCOPES = [HOTKEY_SCOPES.TASK_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL]

// The layered Escape handler's choice, from the page's state and the stores and DOM as they are at the press.
export const decideTaskDetailEscape = (
	input: Pick<
		TaskDetailHotkeyInput,
		| 'hasActiveCommentHoverCard'
		| 'isFullscreen'
		| 'selectedArtifactId'
		| 'editingSessionId'
		| 'isTaskSummaryEditing'
	>,
): TaskDetailEscapeStep => {
	if (input.hasActiveCommentHoverCard) {
		return TaskDetailEscapeStep.HideCommentHoverCard()
	}
	if (input.isFullscreen) {
		return TaskDetailEscapeStep.CloseFullscreen()
	}
	if (input.selectedArtifactId && useFocusStore.getState().focusedArea === 'RIGHT_PANE') {
		return TaskDetailEscapeStep.ReleaseSpatialFocusFromArtifact()
	}
	if (input.selectedArtifactId) {
		return TaskDetailEscapeStep.CloseArtifactPanel()
	}
	// TaskSummary cancels its own edit on Escape.
	if (input.isTaskSummaryEditing()) {
		return TaskDetailEscapeStep.LeftToTaskSummary()
	}
	if (input.editingSessionId !== null) {
		return TaskDetailEscapeStep.CancelSessionEdit()
	}
	if (useFocusStore.getState().focusedSessionId) {
		return TaskDetailEscapeStep.ClearFocusedSession()
	}
	if (useFocusStore.getState().focusedArea !== FOCUSED_AREAS.MAIN) {
		return TaskDetailEscapeStep.FocusMain()
	}
	const activeEl = document.activeElement
	if (activeEl && activeEl !== document.body && activeEl instanceof HTMLElement) {
		return TaskDetailEscapeStep.BlurActiveElement()
	}
	return TaskDetailEscapeStep.GoBack()
}

// What the callback did to the event for each step; `stopImmediate` is `stopImmediatePropagation()`.
const eventEffectsOf = (
	step: TaskDetailEscapeStep,
): { readonly preventDefault: boolean; readonly stop: boolean; readonly stopImmediate: boolean } =>
	TaskDetailEscapeStep.$match(step, {
		HideCommentHoverCard: () => ({ preventDefault: true, stop: true, stopImmediate: false }),
		CloseFullscreen: () => ({ preventDefault: true, stop: false, stopImmediate: false }),
		ReleaseSpatialFocusFromArtifact: () => ({ preventDefault: true, stop: false, stopImmediate: true }),
		CloseArtifactPanel: () => ({ preventDefault: true, stop: false, stopImmediate: false }),
		LeftToTaskSummary: () => ({ preventDefault: false, stop: false, stopImmediate: false }),
		CancelSessionEdit: () => ({ preventDefault: false, stop: false, stopImmediate: false }),
		ClearFocusedSession: () => ({ preventDefault: false, stop: false, stopImmediate: false }),
		FocusMain: () => ({ preventDefault: false, stop: false, stopImmediate: false }),
		BlurActiveElement: () => ({ preventDefault: false, stop: false, stopImmediate: false }),
		GoBack: () => ({ preventDefault: true, stop: false, stopImmediate: false }),
	})

// The step is chosen in `preventDefault`, which runs when the key is accepted and before the press is emitted: it is where
// the callback decided what to do to the event, so the event is handled exactly as it was and the press carries the choice.
const escapeStream = (input: TaskDetailHotkeyInput): Stream.Stream<TaskDetailHotkeyPress> =>
	Stream.suspend(() => {
		const chosen: TaskDetailEscapeStep[] = []
		return appHotkeyStream('Escape', {
			scopes: SCOPES,
			enableOnFormTags: true,
			preventDefault: (event) => {
				const step = decideTaskDetailEscape(input)
				chosen.push(step)
				const effects = eventEffectsOf(step)
				if (effects.stopImmediate) {
					event.stopImmediatePropagation()
				} else if (effects.stop) {
					event.stopPropagation()
				}
				return effects.preventDefault
			},
		}).pipe(
			Stream.flatMap(() => {
				const step = chosen.shift()
				return step === undefined ? Stream.empty : Stream.make(TaskDetailHotkeyPress.Escape({ step }))
			}),
		)
	})

// What shift+r does: rename the focused session (owners only), or the task when no session is focused (owners only).
export const taskDetailRenameTarget = (input: {
	readonly focusedSessionId: string | null
	readonly canEditTask: boolean
}): 'session' | 'task' | 'none' => {
	if (!input.canEditTask) {
		return 'none'
	}
	return input.focusedSessionId !== null ? 'session' : 'task'
}

export const taskDetailHotkeyStream = (input: TaskDetailHotkeyInput): Stream.Stream<TaskDetailHotkeyPress> => {
	const idle = input.editingSessionId === null
	const archiveEnabled = input.canEditTask && !input.hasFocusedSession && idle && !input.selectedArtifactDeleted
	const archiveOptions = { scopes: SCOPES, area: 'MAIN', enableOnFormTags: false } as const
	const presses: Stream.Stream<TaskDetailHotkeyPress>[] = [escapeStream(input)]
	if (input.canCreateSession && idle) {
		presses.push(
			appHotkeyStream('c', { scopes: SCOPES, area: 'MAIN', enableOnFormTags: false }).pipe(
				Stream.map(() => TaskDetailHotkeyPress.CreateSession()),
			),
		)
	}
	if (idle) {
		presses.push(
			appHotkeyStream('t', {
				scopes: SCOPES,
				preventDefault: true,
				stopPropagation: true,
				enableOnFormTags: false,
			}).pipe(Stream.map(() => TaskDetailHotkeyPress.CreateTask())),
			appHotkeyStream('shift+r', { scopes: SCOPES, preventDefault: true, enableOnFormTags: false }).pipe(
				// The focused session is read at the press, as the callback read it.
				Stream.map(() =>
					TaskDetailHotkeyPress.RenameSessionOrTask({
						focusedSessionId: useFocusStore.getState().focusedSessionId,
					}),
				),
			),
			appHotkeyStream(hotkeysCatalog.taskDetail.shortcuts.copyPrimaryUrl.reactHotkeys, {
				scopes: SCOPES,
				preventDefault: true,
				enableOnFormTags: false,
			}).pipe(Stream.map(() => TaskDetailHotkeyPress.CopyPrimaryUrl())),
		)
	}
	if (archiveEnabled) {
		presses.push(
			archiveHotkeyStream(input.archiveBinding, archiveOptions).pipe(
				Stream.map(() => TaskDetailHotkeyPress.ArchiveTask()),
			),
		)
	}
	if (archiveFallbackEnabled(input.archiveBinding, archiveEnabled)) {
		presses.push(
			archiveAdoptionHotkeyStream(archiveOptions).pipe(Stream.map(() => TaskDetailHotkeyPress.ArchiveAdoption())),
		)
	}
	if (input.canEditTask && !input.hasFocusedSession && idle) {
		presses.push(
			appHotkeyStream('shift+d', {
				scopes: SCOPES,
				area: 'MAIN',
				preventDefault: true,
				enableOnFormTags: false,
			}).pipe(Stream.map(() => TaskDetailHotkeyPress.EditDirectory())),
		)
	}
	return Stream.mergeAll(presses, { concurrency: 'unbounded' })
}

// The Escape steps the hook's file performed itself (stores and DOM); the others are the page's. A Command body.
export const runTaskDetailEscapeEffect = (
	step: TaskDetailEscapeStep,
	from: 'archive-tasks' | undefined,
): Effect.Effect<void> =>
	TaskDetailEscapeStep.$match(step, {
		HideCommentHoverCard: () =>
			Effect.sync(() => {
				useHoverCardStore.getState().hideNow()
			}),
		CloseFullscreen: () => Effect.void,
		ReleaseSpatialFocusFromArtifact: () =>
			Effect.sync(() => {
				focusMainAndReleaseSpatialDomFocus()
			}),
		CloseArtifactPanel: () => Effect.void,
		LeftToTaskSummary: () => Effect.void,
		CancelSessionEdit: () => Effect.void,
		ClearFocusedSession: () =>
			Effect.sync(() => {
				useFocusStore.getState().setFocusedSessionId(null, 'keyboard')
			}),
		FocusMain: () =>
			Effect.sync(() => {
				focusMainAndReleaseSpatialDomFocus()
			}),
		BlurActiveElement: () =>
			Effect.sync(() => {
				const activeEl = document.activeElement
				if (activeEl instanceof HTMLElement) {
					activeEl.blur()
				}
				focusMainAndReleaseSpatialDomFocus()
			}),
		// One return path: Board restores the previously focused card from its in-memory focus store, so no route context is needed.
		GoBack: () =>
			from === 'archive-tasks'
				? Effect.sync(() => {
						window.history.back()
					})
				: navigate({ to: '/sessions', search: { tab: 'tasks' } }),
	})

// The copy-primary-URL callback: a Command body.
export const copyTaskDeepLinkEffect = (taskId: string): Effect.Effect<void> =>
	Effect.promise(() => copyTaskDeepLink(taskId))

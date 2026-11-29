import type { KanbanColumns } from '@humanlayer/ui/components/kanban'
import { Data, Effect, Stream } from 'effect'

import { type AppHotkeyOptions, appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import {
	archiveAdoptionHotkeyStream,
	archiveFallbackEnabled,
	archiveHotkeyStream,
	showArchiveAdoptionToastEffect,
} from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { useKanbanFocusStore } from '@/hooks/stores/kanbanFocusStore'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import { copyTaskDeepLink } from '@/utils/sharing-links'

// What a Kanban hotkey asked for. The archive and rename presses carry the focused task read at the press.
export type KanbanHotkeyAction = Data.TaggedEnum<{
	FocusDown: {}
	FocusUp: {}
	FocusLeft: {}
	FocusRight: {}
	OpenFocused: {}
	ClearFocus: {}
	ArchiveFocused: { readonly taskId: string }
	RenameFocused: { readonly taskId: string }
	CopyFocusedUrl: {}
	ExplainArchiveBinding: {}
}>

export const KanbanHotkeyAction = Data.taggedEnum<KanbanHotkeyAction>()

const KANBAN_SCOPES = [HOTKEY_SCOPES.SESSIONS_LIST]

// The hook's `isEnabled`: declare the Subscriptions only while this holds.
export const kanbanHotkeysEnabled = (input: {
	readonly enabled?: boolean
	readonly isCommandPaletteOpen?: boolean
}): boolean => (input.enabled ?? true) && !(input.isCommandPaletteOpen ?? false)

const focusedTaskId = (): string | null => useKanbanFocusStore.getState().focusedTaskId

const plainOptions: AppHotkeyOptions = {
	scopes: KANBAN_SCOPES,
	area: 'MAIN',
	preventDefault: true,
	enableOnFormTags: false,
}

const press = (keys: string, options: AppHotkeyOptions, action: () => KanbanHotkeyAction | null) =>
	appHotkeyStream(keys, options).pipe(
		Stream.flatMap(() => {
			const next = action()
			return next === null ? Stream.empty : Stream.make(next)
		}),
	)

// `useKanbanHotkeys(columns, { onArchiveTask, onRenameTask, enabled })` as one Stream of actions. Declare it only
// while `kanbanHotkeysEnabled(...)`, keyed on the primitives (the columns are not an input: `runKanbanHotkeyAction`
// reads them when the action runs):
//   Subscription.make('kanban-hotkeys', [binding, canArchive, canRename], ([binding, canArchive, canRename]) =>
//     kanbanHotkeyStream({ binding, canArchive, canRename }).pipe(Stream.map(toMessage)))
// `binding` is the settings-selected Archive binding (`archiveBindingStream()`); `canArchive` is
// `onArchiveTask !== undefined` and `canRename` is `onRenameTask !== undefined`. Run `ArchiveFocused` and
// `RenameFocused` with the caller's own callbacks.
export const kanbanHotkeyStream = (input: {
	readonly binding: ArchiveKeybinding
	readonly canArchive: boolean
	readonly canRename: boolean
}): Stream.Stream<KanbanHotkeyAction> => {
	const streams: Stream.Stream<KanbanHotkeyAction>[] = [
		press('j, down', plainOptions, () => KanbanHotkeyAction.FocusDown()),
		press('k, up', plainOptions, () => KanbanHotkeyAction.FocusUp()),
		press('h, left', plainOptions, () => KanbanHotkeyAction.FocusLeft()),
		press('l, right', plainOptions, () => KanbanHotkeyAction.FocusRight()),
		press('enter', plainOptions, () => KanbanHotkeyAction.OpenFocused()),
		press('escape', { scopes: KANBAN_SCOPES, area: 'MAIN' }, () => KanbanHotkeyAction.ClearFocus()),
		press('shift+r', plainOptions, () => {
			const taskId = focusedTaskId()
			return input.canRename && taskId ? KanbanHotkeyAction.RenameFocused({ taskId }) : null
		}),
		press(hotkeysCatalog.global.shortcuts.copyPrimaryUrl.reactHotkeys, plainOptions, () =>
			KanbanHotkeyAction.CopyFocusedUrl(),
		),
	]
	if (input.canArchive) {
		streams.push(
			archiveHotkeyStream(input.binding, plainOptions).pipe(
				Stream.flatMap(() => {
					const taskId = focusedTaskId()
					return taskId ? Stream.make(KanbanHotkeyAction.ArchiveFocused({ taskId })) : Stream.empty
				}),
			),
		)
	}
	if (archiveFallbackEnabled(input.binding, input.canArchive)) {
		streams.push(
			archiveAdoptionHotkeyStream(plainOptions).pipe(
				Stream.map(() => KanbanHotkeyAction.ExplainArchiveBinding()),
			),
		)
	}
	return Stream.mergeAll(streams, { concurrency: 'unbounded' })
}

const focusedCard = (columns: KanbanColumns, taskId: string) =>
	columns.flatMap((column) => column.cards).find((card) => card.id === taskId)

// The effect of an action, for a Command body. `ArchiveFocused` and `RenameFocused` do nothing here: they belong to
// the caller's callbacks.
export const runKanbanHotkeyAction = (action: KanbanHotkeyAction, columns: KanbanColumns): Effect.Effect<void> =>
	KanbanHotkeyAction.$match(action, {
		FocusDown: () => Effect.sync(() => useKanbanFocusStore.getState().focusDown(columns)),
		FocusUp: () => Effect.sync(() => useKanbanFocusStore.getState().focusUp(columns)),
		FocusLeft: () => Effect.sync(() => useKanbanFocusStore.getState().focusLeft(columns)),
		FocusRight: () => Effect.sync(() => useKanbanFocusStore.getState().focusRight(columns)),
		ClearFocus: () => Effect.sync(() => useKanbanFocusStore.getState().clearFocus()),
		OpenFocused: () =>
			Effect.suspend(() => {
				const taskId = focusedTaskId()
				if (!taskId) {
					return Effect.void
				}
				// Drafts open the new-task form; launched tasks open their detail page.
				if (focusedCard(columns, taskId)?.isDraft) {
					return navigate({ to: '/tasks/new', search: { draftId: taskId } })
				}
				return navigate({ to: '/tasks/$taskId', params: { taskId } })
			}),
		CopyFocusedUrl: () =>
			Effect.suspend(() => {
				const taskId = focusedTaskId()
				const card = taskId ? focusedCard(columns, taskId) : undefined
				if (taskId && !card?.isDraft) {
					return Effect.tryPromise(() => copyTaskDeepLink(taskId)).pipe(Effect.ignore)
				}
				return Effect.void
			}),
		ExplainArchiveBinding: () => showArchiveAdoptionToastEffect,
		ArchiveFocused: () => Effect.void,
		RenameFocused: () => Effect.void,
	})

import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'
import { FolderOpen, type IconNode, Terminal } from 'lucide'
import { toast } from 'sonner'

import { type HotkeyPress, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import type { CommandPaletteAction } from '@/hooks/useCommandPaletteAction.ui'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import { openWorkingDirectoryInEditor } from '@/lib/file-opener'
import { isDesktop } from '@/lib/utils'

// `useTaskTerminal(...)` as pieces. The page keeps `isTerminalOpen` in its Model (initially `false`) and wires:
//   Subscription.make('terminal-open', [taskId], ([taskId]) =>
//     terminalOpenStream(taskId).pipe(Stream.map((open) => ChangedTerminalOpen({ open }))))
//   !!task && canEditTask && Subscription.make('terminal-hotkey', terminalToggleHotkeyStream().pipe(Stream.map(() => PressedToggleTerminal())))
//   isDesktop() && !!resolvedWorkingDirectory && Subscription.make('open-editor-hotkey',
//     openEditorHotkeyStream().pipe(Stream.map(() => PressedOpenEditor())))
// `PressedToggleTerminal` runs `toggleTerminalEffect(...)` when `terminalHotkeyApplies(canEditTask)`; `PressedOpenEditor` runs
// `openWorkingDirectoryEffect(resolvedWorkingDirectory)`. Register the two palette actions with `toggleTerminalAction` and
// `openWorkingDirectoryAction` (see `useTaskArchiveAction.ui` for how and why the icon is lucide data).

const terminalOpenKey = (taskId: string) => `terminal-open-task-${taskId}`

export const readTerminalOpen = (taskId: string): boolean => {
	const raw = window.localStorage.getItem(terminalOpenKey(taskId))
	return raw ? JSON.parse(raw) === true : false
}

// `useLocalStorage` (@uidotdev/usehooks) keeps JSON under the key and tells every reader with a window `storage` event; so does this.
const writeTerminalOpen = (taskId: string, open: boolean) => {
	try {
		const stringified = JSON.stringify(open)
		window.localStorage.setItem(terminalOpenKey(taskId), stringified)
		window.dispatchEvent(new StorageEvent('storage', { key: terminalOpenKey(taskId), newValue: stringified }))
	} catch (error) {
		console.warn(error)
	}
}

// The task's terminal state now and after each change. Like the hook, it stores `false` when nothing is stored yet.
export const terminalOpenStream = (taskId: string): Stream.Stream<boolean> =>
	Stream.unwrap(
		Effect.sync(() => {
			if (window.localStorage.getItem(terminalOpenKey(taskId)) === null) {
				writeTerminalOpen(taskId, false)
			}
			return storeStream({
				subscribe: (changed) => {
					window.addEventListener('storage', changed)
					return () => window.removeEventListener('storage', changed)
				},
				read: () => readTerminalOpen(taskId),
			})
		}),
	)

// `setIsTerminalOpen(open)`.
export const setTerminalOpenEffect = (taskId: string, open: boolean): Effect.Effect<void> =>
	Effect.sync(() => {
		writeTerminalOpen(taskId, open)
	})

// `handleToggleTerminal`: with no working directory it only explains, and only to a non-owner without user settings.
export const toggleTerminalEffect = (input: {
	readonly taskId: string
	readonly resolvedWorkingDirectory: string | null
	readonly isTaskOwner: boolean
	readonly hasUserSettings: boolean
}): Effect.Effect<void> =>
	Effect.sync(() => {
		if (!input.resolvedWorkingDirectory) {
			if (!input.isTaskOwner && !input.hasUserSettings) {
				toast.error('You need to create a session first to set a working directory')
			}
			return
		}
		writeTerminalOpen(input.taskId, !readTerminalOpen(input.taskId))
	})

// The palette's `onSelect` for Toggle Terminal: a warning instead of the owner check.
export const toggleTerminalFromPaletteEffect = (input: {
	readonly taskId: string
	readonly resolvedWorkingDirectory: string | null
}): Effect.Effect<void> =>
	Effect.sync(() => {
		if (!input.resolvedWorkingDirectory) {
			toast.warning('Set a working directory first')
			return
		}
		writeTerminalOpen(input.taskId, !readTerminalOpen(input.taskId))
	})

const TERMINAL_HOTKEY_OPTIONS = {
	scopes: [HOTKEY_SCOPES.TASK_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL],
	preventDefault: true,
	enableOnFormTags: true,
	enableOnContentEditable: true,
}

// Cmd+J. Declare it only while `!!task && canEditTask`.
export const terminalToggleHotkeyStream = (): Stream.Stream<HotkeyPress> =>
	hotkeyStream('mod+j', TERMINAL_HOTKEY_OPTIONS)

// The hotkey callback's own guard: desktop apps only, with edit permission.
export const terminalHotkeyApplies = (canEditTask: boolean): boolean => isDesktop() && canEditTask

// Cmd+Shift+O. Declare it only while `isDesktop() && !!resolvedWorkingDirectory`.
export const openEditorHotkeyStream = (): Stream.Stream<HotkeyPress> =>
	hotkeyStream('mod+shift+o', TERMINAL_HOTKEY_OPTIONS)

// The open-in-editor callback: a Command body.
export const openWorkingDirectoryEffect = (resolvedWorkingDirectory: string | null): Effect.Effect<void> =>
	Effect.sync(() => {
		if (!isDesktop() || !resolvedWorkingDirectory) {
			return
		}
		openWorkingDirectoryInEditor(resolvedWorkingDirectory)
	})

export const toggleTerminalAction = (input: {
	readonly canEditTask: boolean
	readonly onSelect: () => void
}): { readonly action: Omit<CommandPaletteAction, 'icon'>; readonly icon: readonly [string, IconNode] } => ({
	action: {
		id: 'toggle-terminal',
		label: 'Toggle Terminal',
		shortcut: hotkeysCatalog.desktopApp.shortcuts.toggleTerminal.display,
		enabled: isDesktop() && input.canEditTask,
		onSelect: input.onSelect,
	},
	icon: ['Terminal', Terminal],
})

export const openWorkingDirectoryAction = (input: {
	readonly resolvedWorkingDirectory: string | null
	readonly onSelect: () => void
}): { readonly action: Omit<CommandPaletteAction, 'icon'>; readonly icon: readonly [string, IconNode] } => ({
	action: {
		id: 'open-working-directory-in-editor',
		label: 'Open Working Directory in Editor',
		shortcut: hotkeysCatalog.desktopApp.shortcuts.openEditor.display,
		enabled: isDesktop() && Boolean(input.resolvedWorkingDirectory),
		onSelect: input.onSelect,
	},
	icon: ['FolderOpen', FolderOpen],
})

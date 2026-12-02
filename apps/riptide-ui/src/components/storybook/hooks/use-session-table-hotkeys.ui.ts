import { Data, Stream } from 'effect'

import type { TableSession } from '@/components/session-table/types'
import { type HotkeyOptions, hotkeyStream } from '@/effect-ui/hotkeys.ui'

export interface UseSessionTableHotkeysOptions {
	sessions: TableSession[]
	focusedSessionId: string | null
	editingSessionId: string | null
	scope: string
	enabled?: boolean

	// Navigation
	onFocusNext: () => void
	onFocusPrevious: () => void

	// Actions
	onActivateSession: (session: TableSession) => void
	onStartEdit: (session: TableSession) => void
	onArchiveOrDiscard: (session: TableSession) => void
	onBypassPermissions: (sessionId: string) => void
}

// What a table hotkey asked for. The hook resolved the session itself; resolve it from the Model with `sessionTableHotkeyState`.
export type SessionTableHotkeyAction = Data.TaggedEnum<{
	FocusNext: {}
	FocusPrevious: {}
	ActivateFocused: {}
	StartEditFocused: {}
	ArchiveFocused: {}
	ArchiveLast: {}
	BypassFocused: {}
}>

export const SessionTableHotkeyAction = Data.taggedEnum<SessionTableHotkeyAction>()

// The hook's return value, and the sessions its callbacks acted on: `focusedSession` for Enter, Shift+R, E and Alt+Y, `lastSession` for g then e.
export const sessionTableHotkeyState = (
	input: Pick<UseSessionTableHotkeysOptions, 'sessions' | 'focusedSessionId' | 'editingSessionId'>,
): {
	readonly focusedSession: TableSession | null
	readonly lastSession: TableSession | undefined
	readonly isEditing: boolean
} => ({
	focusedSession: input.sessions.find((session) => session.id === input.focusedSessionId) ?? null,
	lastSession: input.sessions[input.sessions.length - 1],
	isEditing: input.editingSessionId !== null,
})

// `useSessionTableHotkeys(...)` as one Stream: j and ArrowDown, k and ArrowUp, Enter, Shift+R, E, g then e and Alt+Y.
// Declare it only while the hook was `enabled`, keyed on the primitives:
//   Subscription.make('session-table-hotkeys', [scope, isEditing, hasFocus], ([scope, isEditing, hasFocus]) =>
//     sessionTableHotkeyStream({ scope, isEditing, hasFocus }).pipe(Stream.map(toMessage)))
// `hasFocus` is `focusedSessionId !== null`. An action that needs a session carries none: the Model's `update` finds it
// with `sessionTableHotkeyState` and does nothing when there is none, as the hook's callbacks did.
export const sessionTableHotkeyStream = (input: {
	readonly scope: string
	readonly isEditing: boolean
	readonly hasFocus: boolean
	readonly enabled?: boolean | undefined
}): Stream.Stream<SessionTableHotkeyAction> => {
	if (input.enabled === false || input.isEditing) {
		return Stream.empty
	}
	const scopes = [input.scope]
	const form = { scopes, preventDefault: true, enableOnFormTags: false }
	const presses: ReadonlyArray<{
		readonly when: boolean
		readonly keys: string
		readonly options: HotkeyOptions
		readonly action: SessionTableHotkeyAction
	}> = [
		{ when: true, keys: 'j, ArrowDown', options: { scopes }, action: SessionTableHotkeyAction.FocusNext() },
		{ when: true, keys: 'k, ArrowUp', options: { scopes }, action: SessionTableHotkeyAction.FocusPrevious() },
		{
			when: input.hasFocus,
			keys: 'enter',
			options: { scopes },
			action: SessionTableHotkeyAction.ActivateFocused(),
		},
		{ when: input.hasFocus, keys: 'shift+r', options: form, action: SessionTableHotkeyAction.StartEditFocused() },
		{ when: input.hasFocus, keys: 'e', options: form, action: SessionTableHotkeyAction.ArchiveFocused() },
		{
			when: true,
			keys: 'g>e',
			options: { scopes, preventDefault: true },
			action: SessionTableHotkeyAction.ArchiveLast(),
		},
		{
			when: input.hasFocus,
			keys: 'alt+y, option+y',
			options: { scopes, preventDefault: true },
			action: SessionTableHotkeyAction.BypassFocused(),
		},
	]
	return Stream.mergeAll(
		presses
			.filter((press) => press.when)
			.map((press) => hotkeyStream(press.keys, press.options).pipe(Stream.map(() => press.action))),
		{ concurrency: 'unbounded' },
	)
}

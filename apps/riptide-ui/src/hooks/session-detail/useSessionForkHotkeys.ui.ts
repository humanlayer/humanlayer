import type { Stream } from 'effect'

import { hotkeyStream, type HotkeyPress } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

// The hook's `enabled`: declare the Subscription only while this holds.
export const sessionForkHotkeysEnabled = (input: {
	readonly canManageSession: boolean
	readonly isModalOpen: boolean
	readonly isForkMode: boolean
	readonly userMessageCount: number
}): boolean => input.canManageSession && !input.isModalOpen && (input.isForkMode || input.userMessageCount >= 2)

export type SessionForkToggle = 'cancel' | 'enter'

// What Cmd+Y does: leave fork mode when in it, enter it otherwise. Decide in `update` from the Model's `isForkMode`.
export const sessionForkToggleOf = (isForkMode: boolean): SessionForkToggle => (isForkMode ? 'cancel' : 'enter')

// `useSessionForkHotkeys(...)` as a Stream of Cmd/Ctrl+Y presses (the event is prevented, as the hook's callback did).
//   sessionForkHotkeysEnabled({...}) && Subscription.make('session-fork-hotkeys', sessionForkHotkeyStream().pipe(Stream.map(() => PressedForkToggle())))
export const sessionForkHotkeyStream = (): Stream.Stream<HotkeyPress> =>
	hotkeyStream('mod+y', {
		scopes: [HOTKEY_SCOPES.SESSION_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL],
		enableOnFormTags: true,
		enableOnContentEditable: true,
		preventDefault: true,
	})

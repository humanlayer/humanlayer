import type { Stream } from 'effect'

import { appHotkeyStream, type HotkeyPress } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'

// The `enabled` of the `e` hotkey: declare its Subscription only while this holds.
export const sessionArtifactRestoreHotkeyEnabled = (input: {
	readonly selectedArtifactId: string | null | undefined
	readonly selectedArtifactIsDeleted: boolean | null | undefined
	readonly isModalOpen: boolean
}): boolean => !!input.selectedArtifactId && !!input.selectedArtifactIsDeleted && !input.isModalOpen

// The `enabled` of the Escape hotkey: declare its Subscription only while this holds.
export const sessionArtifactPanelCloseHotkeyEnabled = (input: {
	readonly selectedArtifactId: string | null | undefined
	readonly isModalOpen: boolean
}): boolean => !!input.selectedArtifactId && !input.isModalOpen

// `useSessionArtifactPanelHotkeys(...)` as two Streams. E restores the tombstoned artifact open in the panel; Escape
// closes the preview side panel (matches the X button). The press runs the artifact panel's `handleRestoreSelectedArtifact`
// / `handleArtifactPanelClose`. Key each Subscription on what its `enabled` reads:
//   sessionArtifactRestoreHotkeyEnabled({...}) && Subscription.make('artifact-restore-hotkey', sessionArtifactRestoreHotkeyStream().pipe(Stream.map(toMessage)))
//   sessionArtifactPanelCloseHotkeyEnabled({...}) && Subscription.make('artifact-close-hotkey', sessionArtifactPanelCloseHotkeyStream().pipe(Stream.map(toMessage)))
export const sessionArtifactRestoreHotkeyStream = (): Stream.Stream<HotkeyPress> =>
	appHotkeyStream('e', {
		scopes: [HOTKEY_SCOPES.SESSION_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL],
		area: 'RIGHT_PANE',
	})

export const sessionArtifactPanelCloseHotkeyStream = (): Stream.Stream<HotkeyPress> =>
	appHotkeyStream('Escape', { scopes: [HOTKEY_SCOPES.ARTIFACT_PANEL], area: 'MAIN' })

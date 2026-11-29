import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, type Stream } from 'effect'

import { type AppHotkeyOptions, appHotkeyStream, type HotkeyPress } from '@/effect-ui/hotkeys.ui'
import { type ArchiveKeybinding, useSettingsStore } from '@/hooks/stores/settingsStore'

import { showArchiveAdoptionToast } from './useArchiveHotkey'

// `useArchiveHotkey(handleArchive, options, deps)` as three pieces. Leave `enabled` out of the options: declare each
// Subscription only while the caller's `enabled` held (the fallback also needs `archiveFallbackEnabled`).
//   Subscription.make('archive-binding', archiveBindingStream().pipe(Stream.map(ChangedArchiveBinding)))
//   enabled && Subscription.make('archive-hotkey', [binding], ([binding]) =>
//     archiveHotkeyStream(binding, options).pipe(Stream.map(() => PressedArchive())))
//   archiveFallbackEnabled(binding, enabled) && Subscription.make('archive-adoption-hotkey',
//     archiveAdoptionHotkeyStream(options).pipe(Stream.map(() => PressedArchiveFallback())))
// and `showArchiveAdoptionToastEffect` as a Command body on PressedArchiveFallback. Key the Subscriptions on every
// value the options depend on, as the hook's `dependencies` did.

// The Archive binding selected in settings.
export const archiveBindingStream = (): Stream.Stream<ArchiveKeybinding> =>
	zustandStream(useSettingsStore, (state) => state.archiveKeybinding)

export const readArchiveBinding = (): ArchiveKeybinding => useSettingsStore.getState().archiveKeybinding

// The caller's callback runs on the selected binding, under the caller's own scopes, area and guards.
export const archiveHotkeyStream = (
	binding: ArchiveKeybinding,
	options: AppHotkeyOptions = {},
): Stream.Stream<HotkeyPress> => appHotkeyStream(binding, options)

// The plain-`e` fallback exists only while `mod+e` is selected, and only while the caller is enabled.
export const archiveFallbackEnabled = (binding: ArchiveKeybinding, callerEnabled: boolean): boolean =>
	binding === 'mod+e' && callerEnabled

// Plain `e` under the same guards: it never archives, it explains the new binding.
export const archiveAdoptionHotkeyStream = (options: AppHotkeyOptions = {}): Stream.Stream<HotkeyPress> =>
	appHotkeyStream('e', options)

// The adoption toast for a Command body. Sonner renders its content as React, so it stays in `useArchiveHotkey.tsx`.
export const showArchiveAdoptionToastEffect: Effect.Effect<void> = Effect.sync(() => {
	showArchiveAdoptionToast()
})

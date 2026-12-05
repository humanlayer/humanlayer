import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.react'
import { zustandStream } from '@humanlayer/ui/runtime/store'
import { Effect, type Stream } from 'effect'
import { createElement } from 'react'
import { toast } from 'sonner'

import { type AppHotkeyOptions, appHotkeyStream, type HotkeyPress } from '@/app/hotkeys'
import { CodeLayerToastButtons } from '@/components/CodeLayerToastButtons.react'
import { DismissableToastTitle } from '@/components/DismissableToastTitle.react'
import { type ArchiveKeybinding, useSettingsStore } from '@/hooks/stores/settingsStore'
import { formatShortcut, hotkeysCatalog, resolveKeybindingDisplay } from '@/hotkeysCatalog'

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

/** Stable ID so repeat presses replace the toast instead of stacking copies. */
const ARCHIVE_ADOPTION_TOAST_ID = 'archive-keybinding-adoption'

// The global toaster outlives the page that shows it, and sonner draws React nodes.
const shortcutKey = (label: string) => createElement(KeyboardShortcut, { size: 'xs', children: label })

/** Confirm the switch back to plain `e` and point at Settings for later changes. */
function showArchiveSwitchedToast(): void {
	const settingsLabel = formatShortcut(hotkeysCatalog.global.shortcuts.settings.display)
	toast.success(
		createElement(
			'span',
			{ className: 'inline-flex items-center gap-1.5' },
			'Changed Archive hotkey to ',
			shortcutKey('E'),
		),
		{
			duration: 3000,
			description: createElement(
				'span',
				{ className: 'leading-relaxed' },
				'You can change this later in Settings (',
				shortcutKey(settingsLabel),
				').',
			),
		},
	)
}

/**
 * Explain the new default Archive binding and offer a one-click switch back
 * to plain `e`. Raised by the guarded plain-`e` fallback while `mod+e` is
 * the selected Archive binding.
 */
export function showArchiveAdoptionToast(): void {
	const modLabel = formatShortcut(resolveKeybindingDisplay('mod+e'))
	toast.info(
		createElement(DismissableToastTitle, {
			title: createElement(
				'span',
				{ className: 'inline-flex items-center gap-1.5' },
				'Archive is now ',
				shortcutKey(modLabel),
			),
			description: createElement(
				'span',
				{ className: 'leading-relaxed' },
				'Press ',
				shortcutKey(modLabel),
				' to archive, or use ',
				shortcutKey('E'),
				' instead.',
			),
			onDismiss: () => toast.dismiss(ARCHIVE_ADOPTION_TOAST_ID),
		}),
		{
			id: ARCHIVE_ADOPTION_TOAST_ID,
			duration: 8000,
			action: createElement(CodeLayerToastButtons, {
				variant: 'info',
				toastId: ARCHIVE_ADOPTION_TOAST_ID,
				action: {
					label: 'Use E instead',
					onClick: () => {
						toast.dismiss(ARCHIVE_ADOPTION_TOAST_ID)
						useSettingsStore.getState().setArchiveKeybinding('e')
						showArchiveSwitchedToast()
					},
				},
			}),
		},
	)
}

// The adoption toast for a Command body.
export const showArchiveAdoptionToastEffect: Effect.Effect<void> = Effect.sync(() => {
	showArchiveAdoptionToast()
})

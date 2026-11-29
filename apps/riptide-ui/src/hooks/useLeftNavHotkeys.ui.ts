import { Data, Effect, Stream } from 'effect'

import { focusMainAndReleaseSpatialDomFocus } from '@/components/keyboard-focus-transfer'
import { type AppHotkeyOptions, appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import {
	archiveAdoptionHotkeyStream,
	archiveFallbackEnabled,
	archiveHotkeyStream,
	showArchiveAdoptionToastEffect,
} from '@/hooks/hotkeys/useArchiveHotkey.ui'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'

// What a left-nav hotkey asked for: each is the hook's callback of the same meaning (`onFocusNext`, `onSelect`...).
export type LeftNavHotkeyAction = Data.TaggedEnum<{
	Escape: {}
	FocusNext: {}
	FocusPrev: {}
	Select: {}
	JumpFirst: {}
	JumpLast: {}
	Expand: {}
	Collapse: {}
	Archive: {}
	ExplainArchiveBinding: {}
}>

export const LeftNavHotkeyAction = Data.taggedEnum<LeftNavHotkeyAction>()

const LEFT_NAV_HOST_SCOPES = [
	HOTKEY_SCOPES.ROOT,
	HOTKEY_SCOPES.SESSIONS_LIST,
	HOTKEY_SCOPES.SESSION_DETAIL,
	HOTKEY_SCOPES.TASK_DETAIL,
	HOTKEY_SCOPES.DRAFT_LAUNCHER,
	HOTKEY_SCOPES.ARTIFACT_PANEL,
	HOTKEY_SCOPES.ARTIFACT_FULLSCREEN,
	HOTKEY_SCOPES.ARTIFACT_V2_PANEL_REVIEW,
	HOTKEY_SCOPES.ARTIFACT_V2_FULLSCREEN_REVIEW,
]

const plainOptions: AppHotkeyOptions = { scopes: LEFT_NAV_HOST_SCOPES, area: 'LEFT_NAV' }
const preventedOptions: AppHotkeyOptions = { ...plainOptions, preventDefault: true }

const press = (keys: string, options: AppHotkeyOptions, action: LeftNavHotkeyAction) =>
	appHotkeyStream(keys, options).pipe(Stream.map(() => action))

// `useLeftNavHotkeys({ enabled, onFocusNext, ... })` as one Stream of actions. Declare it only while the hook was
// `enabled`, keyed on the Archive binding (`archiveBindingStream()`); map each action to the caller's message:
//   enabled && Subscription.make('left-nav-hotkeys', [binding], ([binding]) =>
//     leftNavHotkeyStream(binding).pipe(Stream.map(toMessage)))
export const leftNavHotkeyStream = (binding: ArchiveKeybinding): Stream.Stream<LeftNavHotkeyAction> => {
	const streams: Stream.Stream<LeftNavHotkeyAction>[] = [
		press('escape', plainOptions, LeftNavHotkeyAction.Escape()),
		press('j, ArrowDown', plainOptions, LeftNavHotkeyAction.FocusNext()),
		press('k, ArrowUp', plainOptions, LeftNavHotkeyAction.FocusPrev()),
		press('enter', plainOptions, LeftNavHotkeyAction.Select()),
		press('g>g', preventedOptions, LeftNavHotkeyAction.JumpFirst()),
		press('shift+g', preventedOptions, LeftNavHotkeyAction.JumpLast()),
		press('l', plainOptions, LeftNavHotkeyAction.Expand()),
		press('h', plainOptions, LeftNavHotkeyAction.Collapse()),
		archiveHotkeyStream(binding, plainOptions).pipe(Stream.map(() => LeftNavHotkeyAction.Archive())),
	]
	if (archiveFallbackEnabled(binding, true)) {
		streams.push(
			archiveAdoptionHotkeyStream(plainOptions).pipe(
				Stream.map(() => LeftNavHotkeyAction.ExplainArchiveBinding()),
			),
		)
	}
	return Stream.mergeAll(streams, { concurrency: 'unbounded' })
}

// The hook's `handleEscape`, for a Command body on `Escape`.
export const leaveLeftNavForMain: Effect.Effect<void> = Effect.sync(() => {
	focusMainAndReleaseSpatialDomFocus()
})

// The adoption toast, for a Command body on `ExplainArchiveBinding`.
export const explainArchiveBinding: Effect.Effect<void> = showArchiveAdoptionToastEffect

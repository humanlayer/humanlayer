import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Effect, Stream } from 'effect'

import type { TableSession } from '@/components/session-table/types'
import { type HotkeyOptions, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import {
	archiveAdoptionHotkeyStream,
	archiveFallbackEnabled,
	archiveHotkeyStream,
	showArchiveAdoptionToastEffect,
} from '@/hooks/hotkeys/useArchiveHotkey.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import type { ArchiveKeybinding } from '@/hooks/stores/settingsStore'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import { copySessionDeepLink } from '@/utils/sharing-links'

import type { HotkeyScope } from './hotkeys/scopes'

// What a session-table hotkey asked for. The presses that act on the focused session carry its id, read at the press:
// look it up in the table's sessions and do nothing when it is not there, as the hook's `getFocusedSession()` did.
export type SessionTableHotkeyAction = Data.TaggedEnum<{
	FocusNext: {}
	FocusPrevious: {}
	FocusFirst: {}
	FocusLast: {}
	Activate: { readonly sessionId: string }
	StartEdit: { readonly sessionId: string }
	ArchiveOrDiscard: { readonly sessionId: string }
	BypassPermissions: { readonly sessionId: string }
	AutoAcceptEdits: { readonly sessionId: string }
	CopyUrl: { readonly sessionId: string }
	ExplainArchiveBinding: {}
}>

export const SessionTableHotkeyAction = Data.taggedEnum<SessionTableHotkeyAction>()

// The hook's `hasFocus`, as a Stream of its boolean (the Model field starts at the store's value).
export const hasFocusedSessionStream = (): Stream.Stream<boolean> =>
	zustandStream(useFocusStore, (state) => state.focusedSessionId !== null)

export const readHasFocusedSession = (): boolean => useFocusStore.getState().focusedSessionId !== null

// The hook's `hasCopyableSessions`.
export const hasCopyableSessions = (sessions: readonly TableSession[]): boolean =>
	sessions.some((session) => session.status !== 'draft')

const focusedSessionId = (): string | null => useFocusStore.getState().focusedSessionId

const focusedPress = (
	keys: string,
	options: HotkeyOptions,
	action: (sessionId: string) => SessionTableHotkeyAction,
): Stream.Stream<SessionTableHotkeyAction> =>
	hotkeyStream(keys, options).pipe(
		Stream.flatMap(() => {
			const sessionId = focusedSessionId()
			return sessionId === null ? Stream.empty : Stream.make(action(sessionId))
		}),
	)

const press = (keys: string, options: HotkeyOptions, action: SessionTableHotkeyAction) =>
	hotkeyStream(keys, options).pipe(Stream.map(() => action))

// `useSessionTableHotkeys({ scope, enabled, editingSessionId, sessions, ... })` as one Stream of actions. Declare it
// only while `enabled`, keyed on the primitives; the table's callbacks are the caller's `update` cases:
//   enabled && Subscription.make('session-table-hotkeys',
//     [scope, binding, isEditing, hasFocus, hasCopyable],
//     ([scope, binding, isEditing, hasFocus, hasCopyable]) =>
//       sessionTableHotkeyStream({ scope, binding, isEditing, hasFocus, hasCopyable }).pipe(Stream.map(toMessage)))
// `isEditing` is `editingSessionId !== null`, `hasFocus` is `hasFocusedSessionStream()`, `hasCopyable` is
// `hasCopyableSessions(sessions)` and `binding` the Archive binding (`archiveBindingStream()`).
export const sessionTableHotkeyStream = (input: {
	readonly scope: HotkeyScope
	readonly binding: ArchiveKeybinding
	readonly isEditing: boolean
	readonly hasFocus: boolean
	readonly hasCopyable: boolean
}): Stream.Stream<SessionTableHotkeyAction> => {
	const { scope, binding, isEditing, hasFocus, hasCopyable } = input
	const streams: Stream.Stream<SessionTableHotkeyAction>[] = []
	if (!isEditing) {
		const options: HotkeyOptions = { scopes: [scope] }
		const vimOptions: HotkeyOptions = { scopes: [scope], enableOnFormTags: false, preventDefault: true }
		streams.push(
			press('j, ArrowDown', options, SessionTableHotkeyAction.FocusNext()),
			press('k, ArrowUp', options, SessionTableHotkeyAction.FocusPrevious()),
			press('g>g', vimOptions, SessionTableHotkeyAction.FocusFirst()),
			press('shift+g', vimOptions, SessionTableHotkeyAction.FocusLast()),
		)
	}
	if (!isEditing && hasFocus) {
		const options: HotkeyOptions = { scopes: [scope] }
		const preventedOptions: HotkeyOptions = { scopes: [scope], preventDefault: true }
		const archiveOptions: HotkeyOptions = { scopes: [scope], preventDefault: true, enableOnFormTags: false }
		streams.push(
			focusedPress('enter', options, (sessionId) => SessionTableHotkeyAction.Activate({ sessionId })),
			focusedPress('shift+r', archiveOptions, (sessionId) => SessionTableHotkeyAction.StartEdit({ sessionId })),
			archiveHotkeyStream(binding, archiveOptions).pipe(
				Stream.flatMap(() => {
					const sessionId = focusedSessionId()
					return sessionId === null
						? Stream.empty
						: Stream.make(SessionTableHotkeyAction.ArchiveOrDiscard({ sessionId }))
				}),
			),
			focusedPress('alt+y, option+y', preventedOptions, (sessionId) =>
				SessionTableHotkeyAction.BypassPermissions({ sessionId }),
			),
			focusedPress('alt+a, option+a', preventedOptions, (sessionId) =>
				SessionTableHotkeyAction.AutoAcceptEdits({ sessionId }),
			),
		)
		if (archiveFallbackEnabled(binding, true)) {
			streams.push(
				archiveAdoptionHotkeyStream(archiveOptions).pipe(
					Stream.map(() => SessionTableHotkeyAction.ExplainArchiveBinding()),
				),
			)
		}
		if (hasCopyable) {
			streams.push(
				focusedPress(hotkeysCatalog.global.shortcuts.copyPrimaryUrl.reactHotkeys, archiveOptions, (sessionId) =>
					SessionTableHotkeyAction.CopyUrl({ sessionId }),
				),
			)
		}
	}
	return Stream.mergeAll(streams, { concurrency: 'unbounded' })
}

// The effect of `CopyUrl` and `ExplainArchiveBinding`, for a Command body (the other actions are the caller's).
export const copyFocusedSessionUrl = (sessions: readonly TableSession[], sessionId: string): Effect.Effect<void> => {
	const session = sessions.find((candidate) => candidate.id === sessionId)
	if (!session || session.status === 'draft') {
		return Effect.void
	}
	return Effect.tryPromise(() => copySessionDeepLink(session.id)).pipe(Effect.ignore)
}

export const explainArchiveBinding: Effect.Effect<void> = showArchiveAdoptionToastEffect

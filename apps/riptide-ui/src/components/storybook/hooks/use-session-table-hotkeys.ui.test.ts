import { Effect, Stream } from 'effect'
import { describe, expect, test } from 'vitest'

import type { TableSession } from '@/components/session-table/types'

import { sessionTableHotkeyState, sessionTableHotkeyStream } from './use-session-table-hotkeys.ui'

// SAFETY: the hotkey helpers read only `id`.
const session = (id: string): TableSession => ({ id }) as TableSession

describe('sessionTableHotkeyState', () => {
	test('finds the focused and the last session, as the hook did', () => {
		const sessions = [session('a'), session('b'), session('c')]
		const state = sessionTableHotkeyState({ sessions, focusedSessionId: 'b', editingSessionId: null })
		expect(state.focusedSession?.id).toBe('b')
		expect(state.lastSession?.id).toBe('c')
		expect(state.isEditing).toBe(false)
	})

	test('has no focused session for an unknown id, and is editing once a session is', () => {
		const state = sessionTableHotkeyState({ sessions: [], focusedSessionId: 'x', editingSessionId: 'x' })
		expect(state.focusedSession).toBeNull()
		expect(state.lastSession).toBeUndefined()
		expect(state.isEditing).toBe(true)
	})
})

describe('sessionTableHotkeyStream', () => {
	test.each([
		['while a title is being edited', { isEditing: true, hasFocus: true }],
		['when disabled', { isEditing: false, hasFocus: true, enabled: false }],
	])('listens for no key %s', async (_name, input) => {
		const presses = await Effect.runPromise(
			Stream.runCollect(sessionTableHotkeyStream({ scope: 'sessions', ...input })),
		)
		expect(presses).toEqual([])
	})
})

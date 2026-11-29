import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { afterEach, expect, it } from 'vitest'

import { useFocusStore } from '@/hooks/stores/focusStore'

import { SessionTableRowEvents } from './SessionTableRow.ui'
import { WiredSessionTableRow, WiredSessionTableRowMessage } from './WiredSessionTableRow.ui'

const props = {
	session: { id: 's1', status: 'running' },
	focusCursor: 'session',
	isDraftsView: false,
	hideTaskColumn: false,
	showCreatedBy: false,
	compactMode: false,
	hideActionMenu: false,
	isShareLinkHidden: false,
	isArchiveActionHidden: false,
	isBypassActionHidden: false,
	isEditing: false,
	editValue: '',
} as const

afterEach(() => {
	useFocusStore.setState({ focusedSessionId: null, focusedArchivedSessionId: null })
})

it('wired session table row: starts from the store cursor that its focusCursor names', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			useFocusStore.setState({ focusedSessionId: 's1', focusedArchivedSessionId: null })
			const session = yield* Story.make(WiredSessionTableRow, props)
			expect(session.model.isFocused).toBe(true)
			const archived = yield* Story.make(WiredSessionTableRow, { ...props, focusCursor: 'archived-session' })
			expect(archived.model.isFocused).toBe(false)
		}).pipe(Effect.scoped),
	))

it('wired session table row: follows the store and passes the row events on', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(WiredSessionTableRow, props)
			expect(s.subscriptions).toEqual(['focus:"session","s1"'])
			s.send(WiredSessionTableRowMessage.ChangedFocus({ isFocused: true }))
			expect(s.model.isFocused).toBe(true)
			s.send(WiredSessionTableRowMessage.ReportedRowEvent({ event: SessionTableRowEvents.ClickedRow() })).emitted(
				SessionTableRowEvents.ClickedRow(),
			)
		}).pipe(Effect.scoped),
	))

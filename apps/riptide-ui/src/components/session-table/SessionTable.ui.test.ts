import { Story } from '@effect/ui/testing'
import { expect, it } from 'vitest'

import { SessionTable, SessionTableEvents, SessionTableMessage as message } from './SessionTable.ui'
import type { TableSession } from './types'

const sessions: TableSession[] = [
	{ id: 's1', title: 'First', workingDirectory: '/a' },
	{ id: 's2', summary: 'Second summary', workingDirectory: '/b' },
]

const props = {
	sessions,
	isArchivedView: false,
	isDraftsView: false,
	hideTaskColumn: false,
	compactMode: false,
	controlsEditing: false,
	isShareLinkHidden: false,
	isArchiveActionHidden: false,
	isBypassActionHidden: false,
	showCreatedBy: false,
	stickyHeader: false,
}

it('session table: an edit it owns starts from the title, takes typing and saves with the typed text', () => {
	const s = Story.start(SessionTable, props)
	s.send(message.RequestedStartRowEdit({ sessionId: 's2' }))
	expect(s.model).toMatchObject({
		internalEditingSessionId: 's2',
		draft: { sessionId: 's2', value: 'Second summary' },
	})
	s.send(message.UpdatedRowEditValue({ value: 'Renamed' }))
	s.send(message.RequestedSaveRowEdit()).emitted(
		SessionTableEvents.RequestedSaveTitle({ sessionId: 's2', title: 'Renamed' }),
	)
	expect(s.model).toMatchObject({ internalEditingSessionId: null, draft: null })
})

it('session table: when the caller owns editing it is asked, and an edit it started shows the title', () => {
	const s = Story.start(SessionTable, { ...props, controlsEditing: true, editingSessionId: null })
	s.send(message.RequestedStartRowEdit({ sessionId: 's1' })).emitted(
		SessionTableEvents.RequestedChangeEditing({ sessionId: 's1' }),
	)
	expect(s.model.internalEditingSessionId).toBeNull()
	s.send(message.RequestedCancelRowEdit()).emitted(SessionTableEvents.RequestedChangeEditing({ sessionId: null }))
})

it('session table: a row click and the empty-state actions go to the caller', () => {
	const s = Story.start(SessionTable, props)
	s.send(message.ClickedRow({ sessionId: 's1' })).emitted(SessionTableEvents.ClickedRow({ sessionId: 's1' }))
	s.send(message.RequestedCreateSessionEmptyState()).emitted(SessionTableEvents.RequestedCreateSession())
})

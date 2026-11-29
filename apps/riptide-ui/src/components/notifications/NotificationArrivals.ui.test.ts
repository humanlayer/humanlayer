import { expect, it } from 'vitest'

import type { NotificationRow } from '@/lib/notifications/notification-row'

import { advanceArrival, initialArrivalState } from './NotificationArrivals.ui'

const row = (key: string, at: number): NotificationRow => ({
	key,
	kind: 'approval',
	at,
	actors: [{ agent: true }],
	count: 1,
	subject: key,
	taskName: null,
	detail: null,
	destination: { kind: 'session', sessionId: key },
	dismissible: false,
})

it('arrivals: the rows present at the start are not an arrival', () => {
	const rows = [row('a', 10), row('b', 20)]
	const state = initialArrivalState(rows)
	expect(state).toEqual({ announcedUpTo: 20, arrival: null })
	expect(advanceArrival(state, rows, true)).toBe(state)
})

it('arrivals: newer rows make arrival 1 with only the rows newer than what was announced', () => {
	const state = initialArrivalState([row('a', 10)])
	const next = advanceArrival(state, [row('a', 10), row('b', 20), row('c', 30)], true)
	expect(next.announcedUpTo).toBe(30)
	expect(next.arrival?.id).toBe(1)
	expect(next.arrival?.rows.map((candidate) => candidate.key)).toEqual(['b', 'c'])
})

it('arrivals: the next arrival counts up from the last one', () => {
	const first = advanceArrival(initialArrivalState([row('a', 10)]), [row('a', 10), row('b', 20)], true)
	const second = advanceArrival(first, [row('a', 10), row('b', 20), row('c', 30)], true)
	expect(second.arrival?.id).toBe(2)
	expect(second.arrival?.rows.map((candidate) => candidate.key)).toEqual(['c'])
})

it('arrivals: rows that arrive before the first sync are announced as seen, with no arrival', () => {
	const state = initialArrivalState([])
	const next = advanceArrival(state, [row('a', 10)], false)
	expect(next).toEqual({ announcedUpTo: 10, arrival: null })
})

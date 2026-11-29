import { expect, it } from 'vitest'

import { memberNameIn, nextClockDelay, promptSharingOf, sharingWindowKeys } from './access.ui'

it('waits for the window to open, ticks or waits for it to close, and then stops', () => {
	const window = { startedAt: 10_000n, expiresAt: 20_000n }
	expect(nextClockDelay(null, false, 0)).toBeUndefined()
	expect(nextClockDelay({ startedAt: null, expiresAt: null }, true, 0)).toBeUndefined()
	expect(nextClockDelay(window, false, 4_000)).toBe(6_050)
	expect(nextClockDelay(window, false, 12_000)).toBe(8_050)
	expect(nextClockDelay(window, true, 12_000)).toBe(1_000)
	expect(nextClockDelay(window, true, 19_600)).toBe(400)
	expect(nextClockDelay(window, true, 20_000)).toBeUndefined()
	expect(nextClockDelay({ startedAt: 10_000n, expiresAt: null }, true, 12_000)).toBeUndefined()
})

it('keys a window by its instants', () => {
	expect(sharingWindowKeys({ multiplayer_prompting_started_at: 5n, multiplayer_prompting_expires_at: null })).toEqual(
		{ startedAt: '5', expiresAt: null },
	)
})

it('says who may prompt and how long is left', () => {
	const session = {
		multiplayer_prompting_user_ids: ['user-1'],
		multiplayer_prompting_started_at: 1_000n,
		multiplayer_prompting_expires_at: 31_000n,
	}
	expect(promptSharingOf(session, 500)).toEqual({ userIds: ['user-1'], active: false, left: null })
	expect(promptSharingOf(session, 2_000)).toEqual({ userIds: ['user-1'], active: true, left: '29s' })
	expect(promptSharingOf({ ...session, multiplayer_prompting_user_ids: null }, 2_000).active).toBe(false)
})

it('names a member by id, with Someone for one nobody lists', () => {
	const name = memberNameIn(
		new Map([['u1', { id: 'u1', email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' }]]),
	)
	expect(name('u1')).toBe('Ada Lovelace')
	expect(name('u2')).toBe('Someone')
	expect(name(null)).toBe('Someone')
})

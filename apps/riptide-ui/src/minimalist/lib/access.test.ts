import { describe, expect, it } from 'vitest'

import {
	isMultiplayerThread,
	memberFirstName,
	memberName,
	memberNameIn,
	nextClockDelay,
	promptSharingOf,
	sharingWindowKeys,
} from '@/minimalist/lib/access'

describe('memberName', () => {
	it('prefers the full name, then the email', () => {
		expect(memberName({ firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' })).toBe('Ada Lovelace')
		expect(memberName({ email: 'ada@example.com' })).toBe('ada@example.com')
		expect(memberName(undefined)).toBe('Someone')
	})

	it('shortens to a first name or the email before the @', () => {
		expect(memberFirstName({ firstName: 'Ada', email: 'ada@example.com' })).toBe('Ada')
		expect(memberFirstName({ email: 'dex+22@example.com' })).toBe('dex+22')
		expect(memberFirstName(undefined)).toBe('Someone')
	})
})

describe('isMultiplayerThread', () => {
	const solo = { multiplayer_prompting_started_at: null }

	it('is multiplayer once the owner has shared prompting, even with one author', () => {
		expect(isMultiplayerThread({ multiplayer_prompting_started_at: 1n }, ['user_ada'])).toBe(true)
	})

	it('is multiplayer when more than one person wrote in it', () => {
		expect(isMultiplayerThread(solo, ['user_ada', null, 'user_ada'])).toBe(false)
		expect(isMultiplayerThread(solo, ['user_ada', 'user_grace'])).toBe(true)
	})
})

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

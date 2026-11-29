import { describe, expect, test } from 'vitest'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'

import { type LauncherSelectedHostRead, resolveLauncherSelectedHost } from './useLauncherSelectedHost.ui'

const NOW = 1_700_000_000_000
const row = { host_name: 'work-laptop', status: 'online', last_seen: BigInt(NOW), update_state: null } as const
const readOf = (rows: ReadonlyArray<typeof row>): LauncherSelectedHostRead => ({
	...noLiveQueryRead(),
	isReady: true,
	data: rows,
})
const base = { aliases: undefined, localHostId: 'host-local', localPhase: 'idle', nowMs: NOW } as const

describe('resolveLauncherSelectedHost', () => {
	test('is null while no host is chosen or its row has not loaded', () => {
		expect(resolveLauncherSelectedHost({ ...base, hostId: null, hostRead: readOf([row]) })).toBeNull()
		expect(
			resolveLauncherSelectedHost({
				...base,
				hostId: 'host-1',
				hostRead: { ...noLiveQueryRead(), isReady: false },
			}),
		).toBeNull()
	})

	test('names a registered host by its alias, then by its name', () => {
		const aliases = [{ hostId: 'host-1', displayName: 'Desk' }]
		expect(resolveLauncherSelectedHost({ ...base, aliases, hostId: 'host-1', hostRead: readOf([row]) })).toEqual({
			state: 'online',
			registered: true,
			hostLabel: 'Desk',
			isLocal: false,
		})
		expect(resolveLauncherSelectedHost({ ...base, hostId: 'host-1', hostRead: readOf([row]) })?.hostLabel).toBe(
			'work-laptop',
		)
	})

	test('falls back to this device or the start of the id for a host without a row', () => {
		expect(resolveLauncherSelectedHost({ ...base, hostId: 'host-local', hostRead: readOf([]) })).toEqual({
			state: 'offline',
			registered: false,
			hostLabel: 'This device',
			isLocal: true,
		})
		expect(resolveLauncherSelectedHost({ ...base, hostId: 'abcdefgh', hostRead: readOf([]) })).toMatchObject({
			state: 'removed',
			hostLabel: 'abcdef',
		})
	})
})

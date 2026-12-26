import { expect, it, vi } from 'vitest'

import { sessionCapacity } from './memory-pressure'

it('adapts to Darwin normal, warning, critical and unknown pressure', async () => {
	const limits = await Promise.all(
		['1', '2', '4', '0', 'bad'].map((s) => sessionCapacity(undefined, 'darwin', async () => s)),
	)
	expect(limits).toEqual([3, 2, 1, 1, 1])
})

it('uses available Linux memory including reclaimable cache and rejects invalid totals', async () => {
	const limits = await Promise.all(
		[250, 249, 100, 99, 1001, undefined].map((available) =>
			sessionCapacity(
				undefined,
				'linux',
				async () => `MemTotal: 1000 kB\nMemFree: 0 kB\nMemAvailable: ${available} kB\n`,
			),
		),
	)
	expect(limits).toEqual([3, 2, 2, 1, 1, 1])
})

it('serializes on probe failure or unsupported platforms', async () => {
	expect(await sessionCapacity(undefined, 'darwin', async () => Promise.reject(new Error('timeout')))).toBe(1)
	expect(await sessionCapacity(undefined, 'win32')).toBe(1)
})

it('respects stricter storage limits regardless of memory pressure', async () => {
	const read = vi.fn(async () => '1')
	expect(await sessionCapacity({ constrained: true, blocked: undefined }, 'darwin', read)).toBe(1)
	expect(await sessionCapacity({ blocked: 'critical', constrained: undefined }, 'darwin', read)).toBe(0)
	expect(read).not.toHaveBeenCalled()
})

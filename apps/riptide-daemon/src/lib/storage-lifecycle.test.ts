import { randomUUID } from 'node:crypto'
import { lstat, mkdtemp, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ConfigProvider, Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { recordArchivedWorktrees, verificationScratch } from './storage-lifecycle'
import { forecastRisk, storageLevel, tryStorage, withWorkspaceCapacity } from './storage-pressure'

let root: string
beforeEach(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), 'storage-test-')))
	vi.stubEnv('HUMANLAYER_STORAGE_ROOT', undefined)
	vi.stubEnv('HUMANLAYER_STORAGE_HANDOFF', root)
})
afterEach(async () => {
	vi.unstubAllEnvs()
	await rm(root, { recursive: true, force: true })
})

describe('daemon storage pressure', () => {
	it('uses decimal GB and rejects unknown capacity', () => {
		expect([0, 29, 30, 59, 60, 99, 100, 139, 140, NaN].map((n) => storageLevel(n * 1e9))).toEqual([
			'emergency',
			'emergency',
			'critical',
			'critical',
			'constrained',
			'constrained',
			'watch',
			'watch',
			'normal',
			'unavailable',
		])
		expect(tryStorage(join(root, 'missing')).blocked).toBe('unavailable')
		expect(tryStorage(root, 1, false).blocked).toBe('emergency')
		expect(tryStorage(root, 55e9, false).blocked).toBe('critical')
	})

	it('shares one constrained slot, rechecks after release and ignores duplicate release', () => {
		const permit = tryStorage(root, 75e9, false)
		expect(permit.constrained).toBe(true)
		expect(tryStorage(root, 190e9, true).blocked).toBe('busy')
		expect(tryStorage(root, 190e9, false).blocked).toBe('busy')
		permit.release?.()
		permit.release?.()
		const next = tryStorage(root, 180e9, true)
		expect(next.constrained).toBe(true)
		expect(tryStorage(root, 75e9, false).blocked).toBe('busy')
		next.release?.()
	})

	it('shares two normal slots across setup and verification without evicting running work', () => {
		const first = tryStorage(root, 180e9, false)
		const second = tryStorage(root, 180e9, false)
		try {
			expect(first.release).toBeDefined()
			expect(second.release).toBeDefined()
			expect(tryStorage(root, 180e9, false).blocked).toBe('busy')
			first.release?.()
			expect(tryStorage(root, 75e9, false).blocked).toBe('busy')
		} finally {
			first.release?.()
			second.release?.()
		}
	})

	it('cancels a waiting setup without executing it and bypasses disabled enrollment', async () => {
		const start = vi.fn(() => 1)
		const stage = withWorkspaceCapacity(Effect.sync(start))
		const configured = stage.pipe(
			Effect.provideService(
				ConfigProvider.ConfigProvider,
				ConfigProvider.fromUnknown({ HUMANLAYER_STORAGE_ROOT: join(root, 'missing') }),
			),
		)
		const controller = new AbortController()
		const pending = Effect.runPromise(configured, { signal: controller.signal })
		controller.abort()
		await expect(pending).rejects.toBeDefined()
		expect(start).not.toHaveBeenCalled()
		const disabled = stage.pipe(
			Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
		)
		expect(await Effect.runPromise(disabled)).toBe(1)
	})

	it('accepts only fresh short forecasts and ignores links', async () => {
		const file = join(root, 'status.json')
		for (const [age, hours, expected] of [
			[10, 23, true],
			[10, 24, false],
			[7201, 0, false],
			[-500, 0, false],
			[10, null, false],
			[10, '1', false],
		] as const) {
			await writeFile(
				file,
				JSON.stringify({ observed_at_epoch: Date.now() / 1000 - age, capacity: { hours_to_full: hours } }),
			)
			expect(forecastRisk(file)).toBe(expected)
		}
		await writeFile(file, 'invalid')
		expect(forecastRisk(file)).toBe(false)
		await symlink(file, join(root, 'alias'))
		expect(forecastRisk(join(root, 'alias'))).toBe(false)
	})
})

describe('owned verification scratch', () => {
	it('rejects relative and linked roots without allocating through them', async () => {
		const alias = join(root, 'alias')
		await symlink(root, alias)
		await expect(verificationScratch(alias, 'task')).rejects.toThrow('Invalid verification scratch root')
		await expect(verificationScratch('.', 'task')).rejects.toThrow('Invalid verification scratch root')
		expect(await readdir(root)).toEqual(['alias'])
	})
	it('removes only empty directories and marks only successful leftovers', async () => {
		const empty = await verificationScratch(root, '../task')
		await empty.finish(true)
		expect(await readdir(root)).toEqual([])
		for (const success of [true, false]) {
			const work = await verificationScratch(root, '../task')
			await writeFile(join(work.directory, 'output'), 'saved')
			await work.finish(success)
			expect(await readFile(join(work.directory, 'output'), 'utf8')).toBe('saved')
			const marker = join(work.directory, '.humanlayer-complete.json')
			if (success) {
				expect((await lstat(marker)).mode & 0o777).toBe(0o600)
				expect(JSON.parse(await readFile(marker, 'utf8'))).toMatchObject({
					schema_version: 1,
					completed_at_epoch: expect.any(Number),
				})
			} else expect(await readdir(work.directory)).toEqual(['output'])
		}
	})
	it('preserves replaced directories and refuses child-provided completion links', async () => {
		const work = await verificationScratch(root, 'task')
		const outside = join(root, 'outside')
		await writeFile(outside, 'safe')
		await symlink(outside, join(work.directory, '.humanlayer-complete.json'))
		await expect(work.finish(true)).rejects.toMatchObject({ code: 'EEXIST' })
		expect(await readFile(outside, 'utf8')).toBe('safe')
		await rename(work.directory, join(root, 'moved'))
		await symlink(root, work.directory)
		await expect(work.finish(true)).rejects.toThrow('identity')
	})
})

it('writes a deduplicated advisory only after reviewed merged archive on the owning host', async () => {
	const target = { repository: 'test/repo', branch: 'feature', base: 'main', directory: '/missing' }
	const head = { ...target, number: 12, sha: 'a'.repeat(40), merged: true }
	const review = {
		sessionId: randomUUID(),
		source: 'local-qa',
		verdict: 'clean',
		automaticMergeAllowed: true,
		humanCheckpointsSatisfied: true,
		heads: [head],
		findings: [],
		evidence: 'passed',
	}
	const delivery = {
		version: 1,
		authorizedBy: 'user',
		authorizedAt: 123,
		mode: 'merge',
		hostId: 'host',
		sourceSessionId: randomUUID(),
		targets: [target],
		policyAcknowledgement: 'ok',
		phase: 'archived',
		passes: 1,
		recoveryAttempts: 0,
		managedSessionId: null,
		managedAt: 1,
		deliverySessionIds: [],
		workRevision: 'abc',
		heads: [head],
		reviews: [review],
		attention: null,
		lease: null,
	}
	await recordArchivedWorktrees('task', delivery, 'other-host')
	await recordArchivedWorktrees('task', { ...delivery, phase: 'archive' }, 'host')
	await recordArchivedWorktrees('task', { ...delivery, heads: [{ ...head, merged: false }] }, 'host')
	await recordArchivedWorktrees('task', { ...delivery, heads: [{ ...head, sha: 'c'.repeat(40) }] }, 'host')
	expect(await readdir(root)).toEqual([])
	await recordArchivedWorktrees('task', delivery, 'host')
	await recordArchivedWorktrees('task', delivery, 'host')
	const files = await readdir(root)
	expect(files).toHaveLength(1)
	const file = join(root, files[0]!)
	expect((await lstat(file)).mode & 0o777).toBe(0o600)
	expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ task_id: 'task', heads: [head] })
})

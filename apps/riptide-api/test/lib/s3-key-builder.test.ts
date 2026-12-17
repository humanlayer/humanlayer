import { describe, expect, test } from 'vitest'

import { buildBlobKey, buildS3Key, buildUncheckedBlobKey, isBlobKey } from '../../src/lib/s3-key-builder'

describe('buildS3Key', () => {
	test('builds an S3 key for a root-level artifact', () => {
		expect(buildS3Key('org-123', 'task-456', 'plan.md')).toBe('org-123/task-456/plan.md')
	})

	test('builds an S3 key for a nested artifact subpath', () => {
		expect(buildS3Key('org-123', 'task-456', 'research/plan.md')).toBe('org-123/task-456/research/plan.md')
	})

	test('rejects invalid subpaths', () => {
		expect(() => buildS3Key('org-123', 'task-456', '../plan.md')).toThrow()
		expect(() => buildS3Key('org-123', 'task-456', 'research//plan.md')).toThrow()
	})
})

describe('keys for blobs', () => {
	const hash = 'a1'.repeat(32)

	test('come from a SHA-256 hash in lowercase hex, and nothing else', () => {
		expect(buildBlobKey('org', 'task', hash)).toBe('org/task/blobs/' + hash)
		for (const other of ['', 'a1', hash + '0', hash.toUpperCase(), '../' + hash, hash + '\n', 'z'.repeat(64)]) {
			expect(buildBlobKey('org', 'task', other)).toBeUndefined()
			expect(buildUncheckedBlobKey('org', 'task', other)).toMatch(/^org\/task\/blobs\/[0-9a-f-]{36}$/)
		}
	})

	test('are new every time for bytes that storage cannot check', () => {
		const keys = [1, 2].map(() => buildUncheckedBlobKey('org', 'task', hash))
		expect(new Set(keys).size).toBe(2)
		for (const key of keys) expect(isBlobKey(key)).toBe(false)
	})

	test('can be told from the key of a file by its name', () => {
		expect(isBlobKey(buildS3Key('org', 'task', 'blobs/' + hash))).toBe(true)
		for (const name of ['a.png', hash, 'blobs/a.png', 'blobs/' + hash + '/a.png', 'x/blobs/' + hash]) {
			expect(isBlobKey(buildS3Key('org', 'task', name))).toBe(false)
		}
	})
})

import { describe, expect, test } from 'vitest'

import { buildBlobKey, buildS3Key, buildUncheckedBlobKey } from '../../src/lib/s3-key-builder'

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

	test('come from a SHA-256 hash in lowercase hex, and keys for bytes that storage cannot check are new every time', () => {
		expect(buildBlobKey('org', 'task', hash)).toBe('org/task/blobs/' + hash)
		for (const other of ['', hash.toUpperCase(), '../' + hash, hash + '\n']) {
			expect(buildBlobKey('org', 'task', other)).toBeUndefined()
			expect(buildUncheckedBlobKey('org', 'task', other)).toMatch(/^org\/task\/blobs\/[0-9a-f-]{36}$/)
		}
		expect(buildUncheckedBlobKey('org', 'task', hash)).not.toBe(buildUncheckedBlobKey('org', 'task', hash))
	})
})

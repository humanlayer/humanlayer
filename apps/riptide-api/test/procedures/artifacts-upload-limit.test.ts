import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { afterAll, describe, expect, test } from 'vitest'

import { hostUploadRefusal, parseHostUploadLimitMb } from '../../src/lib/constants'
import { createUploadApiArtifactProcedure } from '../../src/orpc/api/artifacts/create-upload.effect'
import { daemonCreateUploadProcedure } from '../../src/orpc/daemon/artifacts/create-upload'
import { createMockApiAuth, createMockApiContext, createMockDaemonAuth, createMockDaemonContext } from '../mocks'
import { bindProcedureToRuntime, createRuntimeWithTestPostgresLayer } from '../utils/effect-procedure-test-runtime'

const MB = 1024 * 1024

describe('HOST_UPLOAD_LIMIT_MB', () => {
	test.each([undefined, '', ' '])('is 200 when it is %o', (value) => {
		expect(parseHostUploadLimitMb(value)).toBe(200)
	})

	test('sets the limit', () => {
		expect(parseHostUploadLimitMb('500')).toBe(500)
	})

	test.each(['0', '-1', '1.5', '200 MB', 'none', '5121'])('stops the server from starting when it is %o', (value) => {
		expect(() => parseHostUploadLimitMb(value)).toThrow('HOST_UPLOAD_LIMIT_MB must be a whole number')
	})
})

describe('an upload from a host', () => {
	// Nothing may be written for a refused file, so any use of the database fails the test.
	const db = new Proxy({} as PostgresJsDatabase, {
		get: () => {
			throw new Error('The database was not expected')
		},
	})
	const effectRuntime = createRuntimeWithTestPostgresLayer(db)
	afterAll(() => effectRuntime.dispose())

	const tooLarge = {
		taskId: randomUUID(),
		fileName: 'recording.mp4',
		contentType: 'video/mp4',
		contentHash: 'a'.repeat(64),
		fileSizeBytes: 200 * MB + 1,
	}
	const refusal = { code: 'BAD_REQUEST', data: { message: 'File size exceeds maximum of 200 MB' } }

	test('can have exactly the limit', () => {
		expect(hostUploadRefusal(200 * MB)).toBeUndefined()
	})

	test('is refused over the limit, from the daemon', async () => {
		const upload = call(daemonCreateUploadProcedure, tooLarge, {
			context: createMockDaemonContext({
				auth: createMockDaemonAuth({ hostId: randomUUID() }),
				services: { db, dbReadReplica: db },
			}),
		})
		await expect(upload).rejects.toMatchObject(refusal)
	})

	test('is refused over the limit, from the CLI and the session plugins', async () => {
		const upload = call(bindProcedureToRuntime(createUploadApiArtifactProcedure, effectRuntime), tooLarge, {
			context: createMockApiContext({ auth: createMockApiAuth(), services: { db, dbReadReplica: db } }),
		})
		await expect(upload).rejects.toMatchObject(refusal)
	})
})

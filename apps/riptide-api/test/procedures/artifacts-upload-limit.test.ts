import { randomUUID } from 'node:crypto'

import { call } from '@orpc/server'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { expect, test } from 'vitest'

import { hostUploadRefusal, parseHostUploadLimitMb } from '../../src/lib/constants'
import { daemonCreateUploadProcedure } from '../../src/orpc/daemon/artifacts/create-upload'
import { createMockDaemonAuth, createMockDaemonContext } from '../mocks'

const MB = 1024 * 1024

test('HOST_UPLOAD_LIMIT_MB is 200 by default, and stops the server from starting when it is not a whole number', () => {
	expect(parseHostUploadLimitMb(undefined)).toBe(200)
	expect(parseHostUploadLimitMb('500')).toBe(500)
	for (const value of ['0', '1.5', '200 MB']) expect(() => parseHostUploadLimitMb(value)).toThrow()
})

test('an upload from a host can have exactly the limit, and is refused over it before anything is written', async () => {
	expect(hostUploadRefusal(200 * MB)).toBeUndefined()
	// Any use of the database fails the test.
	const db = new Proxy({} as PostgresJsDatabase, {
		get: () => {
			throw new Error('The database was not expected')
		},
	})
	const upload = call(
		daemonCreateUploadProcedure,
		{
			taskId: randomUUID(),
			fileName: 'recording.mp4',
			contentType: 'video/mp4',
			contentHash: 'a'.repeat(64),
			fileSizeBytes: 200 * MB + 1,
		},
		{
			context: createMockDaemonContext({
				auth: createMockDaemonAuth({ hostId: randomUUID() }),
				services: { db, dbReadReplica: db },
			}),
		},
	)
	await expect(upload).rejects.toMatchObject({ code: 'BAD_REQUEST' })
})

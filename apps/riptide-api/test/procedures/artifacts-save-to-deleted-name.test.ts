import { randomUUID } from 'node:crypto'

import { artifacts } from '@humanlayer/db/tables/artifacts'
import { organizations } from '@humanlayer/db/tables/organizations'
import { tasks } from '@humanlayer/db/tables/tasks'
import { call } from '@orpc/server'
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { upsertTextArtifactProcedure as liveUpsertTextArtifactProcedure } from '../../src/orpc/api/uploads/upsert-text.effect'
import { daemonCreateUploadProcedure } from '../../src/orpc/daemon/artifacts/create-upload'
import { upsertArtifactProcedure } from '../../src/orpc/daemon/artifacts/upsert'
import {
	createMockApiAuth,
	createMockApiContext,
	createMockDaemonAuth,
	createMockDaemonContext,
	createMockS3Service,
} from '../mocks'
import { bindProcedureToRuntime, createRuntimeWithTestPostgresLayer } from '../utils/effect-procedure-test-runtime'
import { requireExternalTestServices } from '../utils/external-test-services'
import { createTestDb } from '../utils/test-db'

await requireExternalTestServices()

// A host moves the file of a deleted artifact to its trash. So if a save to that name left the
// artifact deleted, the file someone just saved would go to the trash too.
describe('saving to a deleted name restores the artifact', () => {
	const userId = 'user_save_to_deleted_name'
	const workosOrganizationId = 'org_save_to_deleted_name'
	let cleanupTestDb: (() => Promise<void>) | undefined
	let db: PostgresJsDatabase
	let effectRuntime: ReturnType<typeof createRuntimeWithTestPostgresLayer> | undefined
	let organizationId: string
	let taskId: string

	beforeAll(async () => {
		const testDb = await createTestDb('artifacts_save_to_deleted_name')
		cleanupTestDb = testDb.cleanup
		db = testDb.db
		effectRuntime = createRuntimeWithTestPostgresLayer(db)

		const [organization] = await db
			.insert(organizations)
			.values({ name: 'save to deleted name', workos_organization_id: workosOrganizationId })
			.returning()
		if (!organization) throw new Error('Unable to insert organization for setup')
		organizationId = organization.id

		const [task] = await db
			.insert(tasks)
			.values({
				organization_id: organizationId,
				name: 'save to deleted name',
				resource_owner_user_id: userId,
				created_by: userId,
			})
			.returning()
		if (!task) throw new Error('Unable to insert task for setup')
		taskId = task.id
	}, 60000)

	afterAll(async () => {
		await effectRuntime?.dispose()
		await cleanupTestDb?.()
	}, 30000)

	async function insertDeletedArtifact(fileName: string): Promise<string> {
		const [row] = await db
			.insert(artifacts)
			.values({
				task_id: taskId,
				file_name: fileName,
				content: 'old',
				content_hash: 'old',
				resource_owner_user_id: userId,
				organization_id: organizationId,
				created_by: userId,
				is_deleted: true,
				deleted_at: 1n,
				deleted_by: userId,
				trash_batch_id: randomUUID(),
				share_key: randomUUID(),
				share_enabled: true,
				public_permission: 'view',
			})
			.returning()
		if (!row) throw new Error('Unable to insert artifact for setup')
		return row.id
	}

	const readArtifact = async (artifactId: string) => {
		const [row] = await db.select().from(artifacts).where(eq(artifacts.id, artifactId))
		return row
	}

	/** Out of the trash, with its public link still off. */
	const restored = {
		is_deleted: false,
		deleted_at: null,
		deleted_by: null,
		trash_batch_id: null,
		share_enabled: false,
		public_permission: 'off',
	}

	test('daemon artifacts.upsert, where saving again keeps the public link', async () => {
		const artifactId = await insertDeletedArtifact('notes.md')
		const save = (content: string) =>
			call(
				upsertArtifactProcedure,
				{ taskId, fileName: 'notes.md', content },
				{
					context: createMockDaemonContext({
						auth: createMockDaemonAuth({ userId, organizationId, hostId: randomUUID() }),
						services: { db, dbReadReplica: db },
					}),
				},
			)

		await save('new')
		expect(await readArtifact(artifactId)).toMatchObject({ ...restored, content: 'new' })

		const sharing = { share_enabled: true, public_permission: 'comment' } as const
		await db.update(artifacts).set(sharing).where(eq(artifacts.id, artifactId))
		await save('newer')
		expect(await readArtifact(artifactId)).toMatchObject({ ...restored, ...sharing, content: 'newer' })
	})

	test('daemon artifacts.createUpload', async () => {
		const artifactId = await insertDeletedArtifact('screenshots/list.png')

		const result = await call(
			daemonCreateUploadProcedure,
			{
				taskId,
				fileName: 'screenshots/list.png',
				contentType: 'image/png',
				contentHash: 'a'.repeat(64),
				fileSizeBytes: 3,
			},
			{
				context: createMockDaemonContext({
					auth: createMockDaemonAuth({ userId, organizationId, hostId: randomUUID() }),
					services: { db, dbReadReplica: db, s3: createMockS3Service() },
				}),
			},
		)

		expect(result.artifactId).toBe(artifactId)
		expect(await readArtifact(artifactId)).toMatchObject({ ...restored, content_hash: 'a'.repeat(64) })
	})

	test('uploads.upsertText', async () => {
		if (!effectRuntime) throw new Error('The test runtime did not start')
		const artifactId = await insertDeletedArtifact('uploads/notes.md')

		const result = await call(
			bindProcedureToRuntime(liveUpsertTextArtifactProcedure, effectRuntime),
			{ taskId, fileName: 'uploads/notes.md', content: 'new' },
			{
				context: createMockApiContext({
					auth: createMockApiAuth({ userId, organizationId, workosOrganizationId }),
					services: { db, dbReadReplica: db },
				}),
			},
		)

		expect(result.artifactId).toBe(artifactId)
		expect(await readArtifact(artifactId)).toMatchObject({ ...restored, content: 'new' })
	})
})

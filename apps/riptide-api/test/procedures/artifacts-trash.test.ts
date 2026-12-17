import { randomUUID } from 'node:crypto'

import { artifacts } from '@humanlayer/db/tables/artifacts'
import { organizations } from '@humanlayer/db/tables/organizations'
import { taskOrganizationAcl } from '@humanlayer/db/tables/task-organization-acl'
import { tasks } from '@humanlayer/db/tables/tasks'
import { call } from '@orpc/server'
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { deleteArtifactsProcedure as liveDeleteProcedure } from '../../src/orpc/api/artifacts/delete.effect'
import { listArtifactsProcedure as liveListProcedure } from '../../src/orpc/api/artifacts/list.effect'
import { restoreArtifactsProcedure as liveRestoreProcedure } from '../../src/orpc/api/artifacts/restore.effect'
import { updateArtifactDeletionStatusProcedure as liveUpdateDeletionStatusProcedure } from '../../src/orpc/api/artifacts/update-deletion-status.effect'
import { sharedArtifactDownloadUrlProcedure } from '../../src/orpc/api/public/artifacts/download-url'
import { createMockApiAuth, createMockApiContext } from '../mocks'
import { bindProcedureToRuntime, createRuntimeWithTestPostgresLayer } from '../utils/effect-procedure-test-runtime'
import { requireExternalTestServices } from '../utils/external-test-services'
import { createTestDb } from '../utils/test-db'

await requireExternalTestServices()

describe('deleting and restoring artifacts by path', () => {
	const userId = 'user_trash_owner'
	const readerId = 'user_trash_reader'
	const workosOrganizationId = 'org_artifacts_trash'
	let cleanupTestDb: (() => Promise<void>) | undefined
	let db: PostgresJsDatabase
	let effectRuntime: ReturnType<typeof createRuntimeWithTestPostgresLayer> | undefined
	let deleteProcedure: typeof liveDeleteProcedure
	let restoreProcedure: typeof liveRestoreProcedure
	let listProcedure: typeof liveListProcedure
	let updateDeletionStatusProcedure: typeof liveUpdateDeletionStatusProcedure
	let organizationId: string
	let taskId: string

	beforeAll(async () => {
		const testDb = await createTestDb('artifacts_trash')
		cleanupTestDb = testDb.cleanup
		db = testDb.db
		effectRuntime = createRuntimeWithTestPostgresLayer(db)
		deleteProcedure = bindProcedureToRuntime(liveDeleteProcedure, effectRuntime)
		restoreProcedure = bindProcedureToRuntime(liveRestoreProcedure, effectRuntime)
		listProcedure = bindProcedureToRuntime(liveListProcedure, effectRuntime)
		updateDeletionStatusProcedure = bindProcedureToRuntime(liveUpdateDeletionStatusProcedure, effectRuntime)

		const [organization] = await db
			.insert(organizations)
			.values({ name: 'artifacts trash', workos_organization_id: workosOrganizationId })
			.returning()
		if (!organization) throw new Error('Unable to insert organization for setup')
		organizationId = organization.id
	}, 60000)

	afterAll(async () => {
		await effectRuntime?.dispose()
		await cleanupTestDb?.()
	}, 30000)

	beforeEach(async () => {
		taskId = await insertTask()
	})

	async function insertTask(): Promise<string> {
		const [task] = await db
			.insert(tasks)
			.values({
				organization_id: organizationId,
				name: 'artifacts trash',
				resource_owner_user_id: userId,
				created_by: userId,
			})
			.returning()
		if (!task) throw new Error('Unable to insert task for setup')
		return task.id
	}

	async function insertArtifact(fileName: string, fields: Partial<typeof artifacts.$inferInsert> = {}) {
		const [row] = await db
			.insert(artifacts)
			.values({
				task_id: taskId,
				file_name: fileName,
				content: fileName,
				content_hash: fileName,
				resource_owner_user_id: userId,
				organization_id: organizationId,
				created_by: userId,
				last_updated_at: 1000n,
				...fields,
			})
			.returning()
		if (!row) throw new Error('Unable to insert artifact for setup')
		return row.id
	}

	const as = (uid: string) => ({
		context: createMockApiContext({
			auth: createMockApiAuth({ userId: uid, organizationId, workosOrganizationId }),
			services: { db, dbReadReplica: db },
		}),
	})
	const deletePaths = (paths: string[], uid = userId) => call(deleteProcedure, { taskId, paths }, as(uid))
	const restoreArtifacts = (artifactIds: string[], uid = userId) =>
		call(restoreProcedure, { taskId, artifactIds }, as(uid))
	const readArtifact = async (id: string) => (await db.select().from(artifacts).where(eq(artifacts.id, id)))[0]
	const namesLeft = async () => {
		const rows = await db.select().from(artifacts).where(eq(artifacts.task_id, taskId))
		return rows
			.filter((row) => !row.is_deleted)
			.map((row) => row.file_name)
			.sort()
	}

	test('deletes a whole folder, and not a folder whose name only starts the same', async () => {
		const id = await insertArtifact('screens/a.png')
		const nestedId = await insertArtifact('screens/old/b.png')
		for (const name of ['screenshots/c.png', 'evidence/screens/d.png', 'screens.md']) {
			await insertArtifact(name)
		}

		const { artifactIds, transactionId } = await deletePaths(['screens/'])

		expect(artifactIds.sort()).toEqual([id, nestedId].sort())
		expect(transactionId).toMatch(/^\d+$/)
		expect(await namesLeft()).toEqual(['evidence/screens/d.png', 'screens.md', 'screenshots/c.png'])
		expect(await readArtifact(id)).toMatchObject({ is_deleted: true, last_updated_at: 1000n })
	})

	test('returns only the artifacts it deleted, so Undo leaves earlier deletes alone', async () => {
		const earlier = await insertArtifact('screens/old.png')
		await deletePaths(['screens/old.png'])
		const id = await insertArtifact('screens/a.png')

		const { artifactIds } = await deletePaths(['screens/'])
		expect(artifactIds).toEqual([id])

		await restoreArtifacts(artifactIds)
		expect(await namesLeft()).toEqual(['screens/a.png'])
		expect(await readArtifact(earlier)).toMatchObject({ is_deleted: true })
	})

	test('deletes nothing when one of the paths has no artifact', async () => {
		await insertArtifact('screens/a.png')
		await insertArtifact('notes.md')
		await expect(deletePaths(['screens/', 'notes.md', 'missing.md'])).rejects.toMatchObject({
			code: 'NOT_FOUND',
			message: expect.stringContaining('missing.md'),
		})
		expect(await namesLeft()).toEqual(['notes.md', 'screens/a.png'])
	})

	test('leaves the same folder in another task alone, and does not restore it from there', async () => {
		await insertArtifact('screens/a.png')
		const otherTaskId = await insertTask()
		const otherId = await insertArtifact('screens/a.png', { task_id: otherTaskId })
		const { artifactIds } = await deletePaths(['screens/'])
		expect(await readArtifact(otherId)).toMatchObject({ is_deleted: false })

		await expect(call(restoreProcedure, { taskId: otherTaskId, artifactIds }, as(userId))).rejects.toMatchObject({
			code: 'NOT_FOUND',
		})
		expect(await namesLeft()).toEqual([])
	})

	test('needs edit permission to delete and to restore', async () => {
		await insertArtifact('screens/a.png')
		await db.insert(taskOrganizationAcl).values({
			task_id: taskId,
			organization_id: organizationId,
			resource_owner_user_id: userId,
			permission_level: 'read',
			granted_by: userId,
		})
		await expect(deletePaths(['screens/'], readerId)).rejects.toMatchObject({ code: 'FORBIDDEN' })
		expect(await namesLeft()).toEqual(['screens/a.png'])

		const { artifactIds } = await deletePaths(['screens/'])
		await expect(restoreArtifacts(artifactIds, readerId)).rejects.toMatchObject({ code: 'FORBIDDEN' })
		expect(await namesLeft()).toEqual([])
	})

	test('looks like a missing task to someone with no access to it', async () => {
		await insertArtifact('screens/a.png')
		await expect(deletePaths(['screens/'], readerId)).rejects.toMatchObject({ code: 'NOT_FOUND' })
		expect(await namesLeft()).toEqual(['screens/a.png'])
	})

	test('undoes one delete by its IDs and not the others, and can do it twice', async () => {
		const id = await insertArtifact('screens/a.png')
		await insertArtifact('screens/b.png')
		await insertArtifact('notes.md')
		const { artifactIds } = await deletePaths(['screens/'])
		await deletePaths(['notes.md'])

		const { transactionId } = await restoreArtifacts(artifactIds)

		expect(transactionId).toMatch(/^\d+$/)
		expect(await namesLeft()).toEqual(['screens/a.png', 'screens/b.png'])
		expect(await readArtifact(id)).toMatchObject({ is_deleted: false, last_updated_at: 1000n })
		await restoreArtifacts(artifactIds)
		expect(await namesLeft()).toEqual(['screens/a.png', 'screens/b.png'])
	})

	test('restores artifacts by ID, or none of them when one is not in the task', async () => {
		const id = await insertArtifact('screens/a.png')
		await insertArtifact('screens/b.png')
		await deletePaths(['screens/'])

		await expect(restoreArtifacts([id, randomUUID()])).rejects.toMatchObject({ code: 'NOT_FOUND' })
		expect(await namesLeft()).toEqual([])

		await restoreArtifacts([id])
		expect(await namesLeft()).toEqual(['screens/a.png'])
	})

	test('turns off the public link, which stays off after a restore', async () => {
		const shareKey = randomUUID()
		const id = await insertArtifact('demo.html', {
			storage_type: 's3',
			s3_key: 'org/artifact/demo.html',
			content_type: 'text/html',
			share_key: shareKey,
			share_enabled: true,
			public_permission: 'comment',
		})
		const openLink = () =>
			call(
				sharedArtifactDownloadUrlProcedure,
				{ artifactId: id, shareKey },
				{ context: createMockApiContext({ auth: null, services: { db, dbReadReplica: db } }) },
			)
		expect(await openLink()).toHaveProperty('downloadUrl')

		const { artifactIds } = await deletePaths(['demo.html'])
		await expect(openLink()).rejects.toMatchObject({ code: 'NOT_FOUND' })

		await restoreArtifacts(artifactIds)
		await expect(openLink()).rejects.toMatchObject({ code: 'NOT_FOUND' })
		expect(await readArtifact(id)).toMatchObject({
			is_deleted: false,
			share_enabled: false,
			public_permission: 'off',
		})
	})

	test('denies a public link to an artifact deleted before deletes turned links off', async () => {
		const shareKey = randomUUID()
		const id = await insertArtifact('old.html', {
			storage_type: 's3',
			s3_key: 'org/artifact/old.html',
			share_key: shareKey,
			share_enabled: true,
			public_permission: 'view',
			is_deleted: true,
		})
		await expect(
			call(
				sharedArtifactDownloadUrlProcedure,
				{ artifactId: id, shareKey },
				{ context: createMockApiContext({ auth: null, services: { db, dbReadReplica: db } }) },
			),
		).rejects.toMatchObject({ code: 'NOT_FOUND' })

		await restoreArtifacts([id])
		expect(await readArtifact(id)).toMatchObject({ share_enabled: false, public_permission: 'off' })
	})

	test('updateDeletionStatus, which older clients call, deletes and restores the same way', async () => {
		const id = await insertArtifact('notes.md', { share_enabled: true, public_permission: 'view' })
		await call(updateDeletionStatusProcedure, { artifactId: id, isDeleted: true }, as(userId))
		expect(await readArtifact(id)).toMatchObject({
			is_deleted: true,
			share_enabled: false,
			public_permission: 'off',
		})
		await call(updateDeletionStatusProcedure, { artifactId: id, isDeleted: false }, as(userId))
		expect(await readArtifact(id)).toMatchObject({ is_deleted: false, share_enabled: false })
	})

	test('lists one folder, and deleted artifacts only when asked', async () => {
		const id = await insertArtifact('screens/a.png')
		await insertArtifact('screens/b.png')
		await insertArtifact('screenshots/c.png')
		await deletePaths(['screens/b.png'])
		const list = async (input: { path?: string; includeDeleted?: boolean }) =>
			(await call(listProcedure, { taskId, ...input }, as(userId))).artifacts
		const names = async (input: Parameters<typeof list>[0]) =>
			(await list(input)).map((artifact) => artifact.fileName).sort()

		expect(await names({})).toEqual(['screens/a.png', 'screenshots/c.png'])
		expect(await list({ path: 'screens/' })).toEqual([
			{
				id,
				fileName: 'screens/a.png',
				contentHash: 'screens/a.png',
				storageType: 'postgres',
				fileSizeBytes: null,
				isDeleted: false,
				updatedAt: 1000,
			},
		])
		expect(await names({ path: 'screens/', includeDeleted: true })).toEqual(['screens/a.png', 'screens/b.png'])
	})
})

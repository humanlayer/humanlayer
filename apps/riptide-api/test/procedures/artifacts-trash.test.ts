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

		const { artifactIds } = await deletePaths(['screens/'])

		expect(artifactIds.sort()).toEqual([id, nestedId].sort())
		expect(await namesLeft()).toEqual(['evidence/screens/d.png', 'screens.md', 'screenshots/c.png'])
	})

	test('undo restores only what one delete removed', async () => {
		const earlier = await insertArtifact('screens/old.png')
		await deletePaths(['screens/old.png'])
		await insertArtifact('screens/a.png')
		await insertArtifact('notes.md')
		const { artifactIds } = await deletePaths(['screens/'])
		await deletePaths(['notes.md'])

		await restoreArtifacts(artifactIds)
		expect(await namesLeft()).toEqual(['screens/a.png'])
		expect(await readArtifact(earlier)).toMatchObject({ is_deleted: true })
	})

	test('deletes nothing when one of the paths has no artifact', async () => {
		await insertArtifact('screens/a.png')
		await expect(deletePaths(['screens/', 'missing.md'])).rejects.toMatchObject({ code: 'NOT_FOUND' })
		expect(await namesLeft()).toEqual(['screens/a.png'])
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

	test('needs edit permission to delete and to restore, and hides the task from someone without access', async () => {
		await insertArtifact('screens/a.png')
		await expect(deletePaths(['screens/'], readerId)).rejects.toMatchObject({ code: 'NOT_FOUND' })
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
	})

	test('lists one folder, and deleted artifacts only when asked', async () => {
		await insertArtifact('screens/a.png')
		await insertArtifact('screens/b.png')
		await insertArtifact('screenshots/c.png')
		await deletePaths(['screens/b.png'])
		const names = async (input: { path?: string; includeDeleted?: boolean }) =>
			(await call(listProcedure, { taskId, ...input }, as(userId))).artifacts.map((a) => a.fileName).sort()

		expect(await names({})).toEqual(['screens/a.png', 'screenshots/c.png'])
		expect(await names({ path: 'screens/' })).toEqual(['screens/a.png'])
		expect(await names({ path: 'screens/', includeDeleted: true })).toEqual(['screens/a.png', 'screens/b.png'])
	})
})

import { artifacts } from '@humanlayer/db/tables/artifacts'
import { organizations } from '@humanlayer/db/tables/organizations'
import { taskOrganizationAcl } from '@humanlayer/db/tables/task-organization-acl'
import { tasks } from '@humanlayer/db/tables/tasks'
import { call } from '@orpc/server'
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { deleteArtifactsProcedure } from '../../src/orpc/api/artifacts/delete.effect'
import { restoreArtifactsProcedure } from '../../src/orpc/api/artifacts/restore.effect'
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
	let effectRuntime: ReturnType<typeof createRuntimeWithTestPostgresLayer>
	let organizationId: string
	let taskId: string

	beforeAll(async () => {
		const testDb = await createTestDb('artifacts_trash')
		cleanupTestDb = testDb.cleanup
		db = testDb.db
		effectRuntime = createRuntimeWithTestPostgresLayer(db)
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
		const [task] = await db
			.insert(tasks)
			.values({ ...owned(), name: 'trash' })
			.returning()
		if (!task) throw new Error('Unable to insert task for setup')
		taskId = task.id
	})

	const owned = () => ({ organization_id: organizationId, resource_owner_user_id: userId, created_by: userId })
	const insertArtifacts = (...names: string[]) =>
		db
			.insert(artifacts)
			.values(
				names.map((file_name) => ({ ...owned(), task_id: taskId, file_name, content: '', content_hash: '' })),
			)
	const as = (uid: string) => ({
		context: createMockApiContext({
			auth: createMockApiAuth({ userId: uid, organizationId, workosOrganizationId }),
			services: { db, dbReadReplica: db },
		}),
	})
	const deletePaths = (paths: string[], uid = userId) =>
		call(bindProcedureToRuntime(deleteArtifactsProcedure, effectRuntime), { taskId, paths }, as(uid))
	const restore = (artifactIds: string[], uid = userId) =>
		call(bindProcedureToRuntime(restoreArtifactsProcedure, effectRuntime), { taskId, artifactIds }, as(uid))
	const namesLeft = async () => {
		const rows = await db.select().from(artifacts).where(eq(artifacts.task_id, taskId))
		return rows
			.filter((row) => !row.is_deleted)
			.map((row) => row.file_name)
			.sort()
	}

	test('deletes a whole folder, and not a folder whose name only starts the same', async () => {
		await insertArtifacts('screens/a.png', 'screens/old/b.png', 'screenshots/c.png', 'screens.md')
		expect((await deletePaths(['screens/'])).artifactIds).toHaveLength(2)
		expect(await namesLeft()).toEqual(['screens.md', 'screenshots/c.png'])
	})

	test('undo restores only what one delete removed', async () => {
		await insertArtifacts('screens/old.png')
		await deletePaths(['screens/old.png'])
		await insertArtifacts('screens/a.png', 'notes.md')
		const { artifactIds } = await deletePaths(['screens/'])
		await deletePaths(['notes.md'])

		await restore(artifactIds)
		expect(await namesLeft()).toEqual(['screens/a.png'])
	})

	test('needs edit permission to delete and to restore', async () => {
		await insertArtifacts('screens/a.png')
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
		await expect(restore(artifactIds, readerId)).rejects.toMatchObject({ code: 'FORBIDDEN' })
		expect(await namesLeft()).toEqual([])
	})
})

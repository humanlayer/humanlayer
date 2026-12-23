import { randomUUID } from 'node:crypto'

import { artifacts } from '@humanlayer/db/tables/artifacts'
import { organizations } from '@humanlayer/db/tables/organizations'
import { sharedFolders } from '@humanlayer/db/tables/shared-folders'
import { taskUserAcl } from '@humanlayer/db/tables/task-user-acl'
import { tasks } from '@humanlayer/db/tables/tasks'
import { userSettings } from '@humanlayer/db/tables/user-settings'
import { call } from '@orpc/server'
import { and, eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { getArtifactProcedure } from '../../src/orpc/api/artifacts/get.effect'
import { listArtifactsProcedure } from '../../src/orpc/api/artifacts/list.effect'
import { shareFolderProcedure } from '../../src/orpc/api/folders/share.effect'
import { unshareFolderProcedure } from '../../src/orpc/api/folders/unshare.effect'
import { upsertArtifactProcedure } from '../../src/orpc/daemon/artifacts/upsert'
import { createInMemoryObjectStore } from '../fixtures/object-store'
import { createMockApiAuth, createMockApiContext, createMockDaemonAuth, createMockDaemonContext } from '../mocks'
import { bindProcedureToRuntime, createRuntimeWithTestPostgresLayer } from '../utils/effect-procedure-test-runtime'
import { requireExternalTestServices } from '../utils/external-test-services'
import { createTestDb } from '../utils/test-db'

await requireExternalTestServices()

describe('folders shared between tasks', () => {
	/** Owns the source task. */
	const designer = 'user_designer'
	/** Owns the task that the folder is shared with. */
	const developer = 'user_developer'
	const stranger = 'user_stranger'
	const workosOrganizationId = 'org_folders'
	const store = createInMemoryObjectStore()
	let cleanupTestDb: (() => Promise<void>) | undefined
	let db: PostgresJsDatabase
	let effectRuntime: ReturnType<typeof createRuntimeWithTestPostgresLayer>
	let organizationId: string
	let sourceTaskId: string
	let taskId: string

	beforeAll(async () => {
		const testDb = await createTestDb('folders')
		cleanupTestDb = testDb.cleanup
		db = testDb.db
		effectRuntime = createRuntimeWithTestPostgresLayer(db, { s3: store.layer })
		const [organization] = await db
			.insert(organizations)
			.values({ name: 'folders', workos_organization_id: workosOrganizationId })
			.returning()
		if (!organization) throw new Error('Unable to insert organization for setup')
		organizationId = organization.id
		await db.insert(userSettings).values(
			[designer, developer, stranger].map((user_id) => ({
				user_id,
				organization_id: organizationId,
				experiment_flags: { artifactFoldersEnabled: true },
			})),
		)
	}, 60_000)

	afterAll(async () => {
		await effectRuntime?.dispose()
		await cleanupTestDb?.()
	}, 30_000)

	beforeEach(async () => {
		sourceTaskId = await insertTask(designer)
		taskId = await insertTask(developer)
		await grant(sourceTaskId, designer, developer, 'read')
		await saveText(sourceTaskId, 'shots/a.md', designer)
	})

	async function insertTask(owner: string): Promise<string> {
		const [task] = await db
			.insert(tasks)
			.values({
				organization_id: organizationId,
				name: 'folders',
				resource_owner_user_id: owner,
				created_by: owner,
			})
			.returning()
		if (!task) throw new Error('Unable to insert task for setup')
		return task.id
	}
	const grant = (task: string, owner: string, user: string, level: 'read' | 'edit') =>
		db.insert(taskUserAcl).values({
			task_id: task,
			organization_id: organizationId,
			resource_owner_user_id: owner,
			subject_user_id: user,
			permission_level: level,
			granted_by: owner,
		})

	const apiContext = (userId: string) => ({
		context: createMockApiContext({
			auth: createMockApiAuth({ userId, organizationId, workosOrganizationId }),
			services: { db, dbReadReplica: db, effectRuntime },
		}),
	})
	const saveText = (task: string, fileName: string, userId = developer) =>
		call(
			upsertArtifactProcedure,
			{ taskId: task, fileName, content: fileName },
			{
				context: createMockDaemonContext({
					auth: createMockDaemonAuth({ userId, organizationId, hostId: randomUUID() }),
					services: { db, dbReadReplica: db, effectRuntime, s3: store.service },
				}),
			},
		)
	const share = (userId = developer) =>
		call(
			bindProcedureToRuntime(shareFolderProcedure, effectRuntime),
			{ sourceTaskId, sourcePath: 'shots', taskId, name: 'design' },
			apiContext(userId),
		)
	const sharesOf = (task: string) => db.select().from(sharedFolders).where(eq(sharedFolders.task_id, task))
	const livePaths = async (task: string) => {
		const rows = await db
			.select()
			.from(artifacts)
			.where(and(eq(artifacts.task_id, task), eq(artifacts.is_deleted, false)))
		return rows.map((row) => row.file_name).sort()
	}

	test('sharing needs read access to the source and edit access to the task', async () => {
		await grant(taskId, developer, stranger, 'edit')
		await expect(share(stranger)).rejects.toMatchObject({ code: 'NOT_FOUND' })
		await grant(taskId, developer, designer, 'read')
		await expect(share(designer)).rejects.toMatchObject({ code: 'FORBIDDEN' })
		expect(await sharesOf(taskId)).toEqual([])

		const saved = await share()
		expect(await sharesOf(taskId)).toMatchObject([
			{ id: saved.sharedFolderId, name: 'design', source_task_id: sourceTaskId, source_path: 'shots' },
		])
	})

	test('someone without the artifact folders experiment cannot share a folder', async () => {
		await grant(taskId, developer, 'user_without_folders', 'edit')
		await expect(share('user_without_folders')).rejects.toMatchObject({
			code: 'BAD_REQUEST',
			message: expect.stringContaining('Settings > Experiments'),
		})
	})

	test('a shared folder is read-only, until the task stops sharing it', async () => {
		await share()
		for (const fileName of ['design/a.md', 'design', 'DESIGN/deep/b.md'])
			await expect(saveText(taskId, fileName)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
		expect(await livePaths(taskId)).toEqual([])

		const unshare = bindProcedureToRuntime(unshareFolderProcedure, effectRuntime)
		await call(unshare, { taskId, name: 'design' }, apiContext(developer))
		await saveText(taskId, 'design/plan.md')
		expect(await livePaths(taskId)).toEqual(['design/plan.md'])
		expect(await livePaths(sourceTaskId)).toEqual(['shots/a.md'])
	})

	test('reading a source file checks access to the source task, not the task it is shared with', async () => {
		await share()
		await grant(taskId, developer, stranger, 'edit')
		const read = (userId: string) =>
			call(
				bindProcedureToRuntime(getArtifactProcedure, effectRuntime),
				{ taskId: sourceTaskId, fileName: 'shots/a.md' },
				apiContext(userId),
			)

		await expect(read(developer)).resolves.toBeDefined()
		await expect(read(stranger)).rejects.toMatchObject({ code: 'NOT_FOUND' })
		const listed = await call(
			bindProcedureToRuntime(listArtifactsProcedure, effectRuntime),
			{ taskId },
			apiContext(stranger),
		)
		expect(JSON.stringify(listed)).not.toContain('.md')

		await db.delete(taskUserAcl).where(eq(taskUserAcl.task_id, sourceTaskId))
		await expect(read(developer)).rejects.toMatchObject({ code: 'NOT_FOUND' })
	})
})

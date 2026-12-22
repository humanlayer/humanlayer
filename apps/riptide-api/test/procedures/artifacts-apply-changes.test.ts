import { randomUUID } from 'node:crypto'

import { artifacts } from '@humanlayer/db/tables/artifacts'
import { organizations } from '@humanlayer/db/tables/organizations'
import { taskUserAcl } from '@humanlayer/db/tables/task-user-acl'
import { tasks } from '@humanlayer/db/tables/tasks'
import { call } from '@orpc/server'
import { eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { hash as hashText } from 'ohash'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { createUploadProcedure } from '../../src/orpc/api/uploads/create.effect'
import { getPresignedUrlProcedure } from '../../src/orpc/api/uploads/get-presigned-url.effect'
import { daemonApplyArtifactChangesProcedure } from '../../src/orpc/daemon/artifacts/apply-changes.effect'
import { daemonCreateUploadProcedure } from '../../src/orpc/daemon/artifacts/create-upload'
import { upsertArtifactProcedure } from '../../src/orpc/daemon/artifacts/upsert'
import { createInMemoryObjectStore } from '../fixtures/object-store'
import { createMockApiAuth, createMockApiContext, createMockDaemonAuth, createMockDaemonContext } from '../mocks'
import { bindProcedureToRuntime, createRuntimeWithTestPostgresLayer } from '../utils/effect-procedure-test-runtime'
import { requireExternalTestServices } from '../utils/external-test-services'
import { createTestDb } from '../utils/test-db'

await requireExternalTestServices()

describe('moves and deletes from a task folder', () => {
	const owner = 'user_owner'
	const reader = 'user_reader'
	const workosOrganizationId = 'org_artifacts_apply_changes'
	const store = createInMemoryObjectStore()
	let cleanupTestDb: (() => Promise<void>) | undefined
	let db: PostgresJsDatabase
	let effectRuntime: ReturnType<typeof createRuntimeWithTestPostgresLayer>
	let organizationId: string
	let taskId: string

	beforeAll(async () => {
		const testDb = await createTestDb('artifacts_apply_changes')
		cleanupTestDb = testDb.cleanup
		db = testDb.db
		effectRuntime = createRuntimeWithTestPostgresLayer(db, { s3: store.layer })
		const [organization] = await db
			.insert(organizations)
			.values({ name: 'apply changes', workos_organization_id: workosOrganizationId })
			.returning()
		if (!organization) throw new Error('Unable to insert organization for setup')
		organizationId = organization.id
	}, 60_000)

	afterAll(async () => {
		await effectRuntime?.dispose()
		await cleanupTestDb?.()
	}, 30_000)

	beforeEach(async () => {
		store.objects.clear()
		taskId = await insertTask()
	})

	async function insertTask(): Promise<string> {
		const [task] = await db
			.insert(tasks)
			.values({
				organization_id: organizationId,
				name: 'apply',
				resource_owner_user_id: owner,
				created_by: owner,
			})
			.returning()
		if (!task) throw new Error('Unable to insert task for setup')
		return task.id
	}

	const daemonContext = (userId = owner) => ({
		context: createMockDaemonContext({
			auth: createMockDaemonAuth({ userId, organizationId, hostId: randomUUID() }),
			services: { db, dbReadReplica: db, effectRuntime, s3: store.service },
		}),
	})
	const apiContext = () => ({
		context: createMockApiContext({
			auth: createMockApiAuth({ userId: owner, organizationId, workosOrganizationId }),
			services: { db, dbReadReplica: db, effectRuntime },
		}),
	})

	const saveText = async (fileName: string, content: string) =>
		(await call(upsertArtifactProcedure, { taskId, fileName, content }, daemonContext())).artifactId

	interface Changes {
		moves?: { artifactId: string; from: string; to: string }[]
		deletes?: { artifactId: string; path: string; contentHash: string }[]
	}
	const apply = (changes: Changes, userId = owner, inTask = taskId) =>
		call(
			bindProcedureToRuntime(daemonApplyArtifactChangesProcedure, effectRuntime),
			{ taskId: inTask, sessionId: randomUUID(), moves: [], deletes: [], ...changes },
			daemonContext(userId),
		)

	const readRow = async (artifactId: string) => {
		const [row] = await db.select().from(artifacts).where(eq(artifacts.id, artifactId))
		if (!row) throw new Error('The artifact is gone')
		return row
	}
	/** What the files of the task are called, and which artifact each one is. */
	const liveFiles = async () => {
		const rows = await db.select().from(artifacts).where(eq(artifacts.task_id, taskId))
		return Object.fromEntries(rows.filter((row) => !row.is_deleted).map((row) => [row.file_name, row.id]))
	}

	test('a move keeps the artifact and its bytes, even when an older app uploads to the name it left', async () => {
		const image = { taskId, fileName: 'a.png', contentType: 'image/png' }
		const created = await call(
			daemonCreateUploadProcedure,
			{ ...image, contentHash: 'old-hash', fileSizeBytes: 11 },
			daemonContext(),
		)
		store.put(created.uploadUrl, 'old picture')
		const { uploadUrl } = await call(
			bindProcedureToRuntime(getPresignedUrlProcedure, effectRuntime),
			image,
			apiContext(),
		)

		await apply({ moves: [{ artifactId: created.artifactId, from: 'a.png', to: 'shots/a.png' }] })
		store.put(uploadUrl, 'new picture')
		const { artifactId: added } = await call(
			bindProcedureToRuntime(createUploadProcedure, effectRuntime),
			{ ...image, contentHash: 'new-hash', fileSizeBytes: 11 },
			apiContext(),
		)

		expect(await liveFiles()).toEqual({ 'a.png': added, 'shots/a.png': created.artifactId })
		expect(store.objects.get((await readRow(created.artifactId)).s3_key ?? '')).toBe('old picture')
	})

	test.each(['.trash/a.md', '.Trash/a.md', '.humanlayer-shared-folders.json'])(
		'refuses a save or a move to %s, which hosts keep for themselves',
		async (path) => {
			const id = await saveText('a.md', 'a')
			await expect(saveText(path, 'x')).rejects.toMatchObject({ code: 'BAD_REQUEST' })
			const move = { artifactId: id, from: 'a.md', to: path }
			await expect(apply({ moves: [move] })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
			expect(await liveFiles()).toEqual({ 'a.md': id })
		},
	)

	test('keeps a file whose content is newer than what the host deleted', async () => {
		const [edited, other] = [await saveText('edited', 'first'), await saveText('other', 'other')]
		await saveText('edited', 'second')
		const deletes = [
			{ artifactId: edited, path: 'edited', contentHash: hashText('first') },
			{ artifactId: other, path: 'other', contentHash: hashText('other') },
		]

		expect(await apply({ deletes })).toMatchObject({ deleted: [{ artifactId: other, path: 'other' }] })
		expect(await liveFiles()).toEqual({ edited })
	})

	test('changes nothing for a reader, or from a host of another task', async () => {
		const id = await saveText('a.md', 'a')
		await db.insert(taskUserAcl).values({
			task_id: taskId,
			organization_id: organizationId,
			resource_owner_user_id: owner,
			subject_user_id: reader,
			permission_level: 'read',
			granted_by: owner,
		})
		await expect(apply({ moves: [{ artifactId: id, from: 'a.md', to: 'b.md' }] }, reader)).rejects.toMatchObject({
			code: 'FORBIDDEN',
		})
		const deletes = [{ artifactId: id, path: 'a.md', contentHash: hashText('a') }]
		const fromOtherTask = await apply({ deletes }, owner, await insertTask())
		expect(fromOtherTask.deleted).toEqual([])
		expect(await liveFiles()).toEqual({ 'a.md': id })
	})
})

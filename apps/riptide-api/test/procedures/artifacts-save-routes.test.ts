import { createHash, randomUUID } from 'node:crypto'

import { artifactVersions } from '@humanlayer/db/tables/artifact-versions'
import { artifacts } from '@humanlayer/db/tables/artifacts'
import { organizations } from '@humanlayer/db/tables/organizations'
import { taskUserAcl } from '@humanlayer/db/tables/task-user-acl'
import { tasks } from '@humanlayer/db/tables/tasks'
import { call } from '@orpc/server'
import { asc, eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { createUploadProcedure } from '../../src/orpc/api/uploads/create.effect'
import { getPresignedUrlProcedure } from '../../src/orpc/api/uploads/get-presigned-url.effect'
import { daemonCreateUploadProcedure } from '../../src/orpc/daemon/artifacts/create-upload'
import { daemonRequestUploadProcedure } from '../../src/orpc/daemon/artifacts/request-upload.effect'
import { daemonSaveUploadProcedure } from '../../src/orpc/daemon/artifacts/save-upload.effect'
import { createInMemoryObjectStore } from '../fixtures/object-store'
import { createMockApiAuth, createMockApiContext, createMockDaemonAuth, createMockDaemonContext } from '../mocks'
import { bindProcedureToRuntime, createRuntimeWithTestPostgresLayer } from '../utils/effect-procedure-test-runtime'
import { requireExternalTestServices } from '../utils/external-test-services'
import { createTestDb } from '../utils/test-db'

await requireExternalTestServices()

const sha256 = (bytes: string) => createHash('sha256').update(bytes).digest('hex')

// Every route that saves an artifact goes through one save, so most rules are checked on one route.
describe('saving an image', () => {
	const owner = 'user_owner'
	const editor = 'user_editor'
	const reader = 'user_reader'
	const workosOrganizationId = 'org_artifacts_save_routes'
	const store = createInMemoryObjectStore()
	let cleanupTestDb: (() => Promise<void>) | undefined
	let db: PostgresJsDatabase
	let effectRuntime: ReturnType<typeof createRuntimeWithTestPostgresLayer>
	let organizationId: string
	let taskId: string

	beforeAll(async () => {
		const testDb = await createTestDb('artifacts_save_routes')
		cleanupTestDb = testDb.cleanup
		db = testDb.db
		effectRuntime = createRuntimeWithTestPostgresLayer(db, { s3: store.layer })
		const [organization] = await db
			.insert(organizations)
			.values({ name: 'save routes', workos_organization_id: workosOrganizationId })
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
		const [task] = await db
			.insert(tasks)
			.values({ organization_id: organizationId, name: 'save', resource_owner_user_id: owner, created_by: owner })
			.returning()
		if (!task) throw new Error('Unable to insert task for setup')
		taskId = task.id
		const share = { task_id: task.id, organization_id: organizationId, resource_owner_user_id: owner }
		await db.insert(taskUserAcl).values([
			{ ...share, subject_user_id: editor, permission_level: 'edit', granted_by: owner },
			{ ...share, subject_user_id: reader, permission_level: 'read', granted_by: owner },
		])
	})

	const daemonContext = (userId: string) => ({
		context: createMockDaemonContext({
			auth: createMockDaemonAuth({ userId, organizationId, hostId: randomUUID() }),
			services: { db, dbReadReplica: db, effectRuntime, s3: store.service },
		}),
	})
	const apiContext = (userId: string) => ({
		context: createMockApiContext({
			auth: createMockApiAuth({ userId, organizationId, workosOrganizationId }),
			services: { db, dbReadReplica: db, effectRuntime },
		}),
	})

	const describeBlob = (fileName: string, bytes: string, contentHash = sha256(bytes)) => ({
		taskId,
		fileName,
		contentType: 'image/png',
		contentHash,
		fileSizeBytes: Buffer.byteLength(bytes),
	})
	/** A host that has the server sign the hash of the bytes, and saves once storage has them. */
	const save = async (fileName: string, bytes: string, userId = editor) => {
		const file = describeBlob(fileName, bytes)
		const request = bindProcedureToRuntime(daemonRequestUploadProcedure, effectRuntime)
		const { uploadUrl, headers } = await call(request, file, daemonContext(userId))
		store.put(uploadUrl, bytes, headers)
		return call(bindProcedureToRuntime(daemonSaveUploadProcedure, effectRuntime), file, daemonContext(userId))
	}
	/** An older host, which says what hash it has without storage checking it. */
	const saveUnchecked = async (fileName: string, bytes: string, contentHash: string) => {
		const file = describeBlob(fileName, bytes, contentHash)
		const { uploadUrl } = await call(daemonCreateUploadProcedure, file, daemonContext(editor))
		store.put(uploadUrl, bytes)
	}
	/** An app that doesn't send the hash first, and so uploads to the name. */
	const saveFromOldApp = async (fileName: string, bytes: string) => {
		const file = describeBlob(fileName, bytes)
		const { uploadUrl } = await call(
			bindProcedureToRuntime(getPresignedUrlProcedure, effectRuntime),
			{ taskId, fileName, contentType: file.contentType },
			apiContext(editor),
		)
		store.put(uploadUrl, bytes)
		return call(bindProcedureToRuntime(createUploadProcedure, effectRuntime), file, apiContext(editor))
	}

	const readRow = async (artifactId: string) => {
		const [row] = await db.select().from(artifacts).where(eq(artifacts.id, artifactId))
		if (!row) throw new Error('The artifact is gone')
		return row
	}
	const blobKey = (bytes: string) => `${organizationId}/${taskId}/blobs/${sha256(bytes)}`

	test('keeps the old bytes in a version', async () => {
		const { artifactId } = await save('shots/a.png', 'first')
		await save('shots/a.png', 'second')

		const versions = await db
			.select()
			.from(artifactVersions)
			.where(eq(artifactVersions.artifact_id, artifactId))
			.orderBy(asc(artifactVersions.version_number))
		const history = [...versions, await readRow(artifactId)].map(({ s3_key }) => store.objects.get(s3_key ?? ''))
		expect(history).toEqual(['first', 'second'])
	})

	test('never lets bytes that storage did not check replace bytes stored under their hash', async () => {
		const { artifactId } = await save('a.png', 'real')
		await expect(saveFromOldApp(`blobs/${sha256('real')}`, 'fake')).rejects.toMatchObject({ code: 'BAD_REQUEST' })
		await saveUnchecked('a.png', 'fake', sha256('real'))
		await saveUnchecked('b.png', 'fake', sha256('real'))
		await saveUnchecked(`blobs/${sha256('real')}`, 'fake', 'not-a-sha')
		await saveUnchecked('c.png', 'fake', '../../other')

		expect((await readRow(artifactId)).s3_key).toBe(blobKey('real'))
		expect(store.objects.get(blobKey('real'))).toBe('real')
		for (const key of store.objects.keys()) expect(key.startsWith(`${organizationId}/${taskId}/`)).toBe(true)
	})

	// A host moves the file of a deleted artifact to its trash, so a save that left it deleted would lose the file.
	test('takes the artifact out of the trash, with its public link off', async () => {
		const { artifactId } = await save('a.png', 'first')
		await db
			.update(artifacts)
			.set({ is_deleted: true, share_enabled: true, public_permission: 'view' })
			.where(eq(artifacts.id, artifactId))

		expect((await save('a.png', 'first')).artifactId).toBe(artifactId)
		expect(await readRow(artifactId)).toMatchObject({ is_deleted: false, share_enabled: false })
	})

	test('refuses someone who can only read the task, and a task that is not there', async () => {
		await expect(save('a.png', 'first', reader)).rejects.toMatchObject({ code: 'FORBIDDEN' })
		await expect(save('a.png', 'first', 'user_stranger')).rejects.toMatchObject({ code: 'NOT_FOUND' })
		expect(await db.select().from(artifacts).where(eq(artifacts.task_id, taskId))).toEqual([])
	})
})

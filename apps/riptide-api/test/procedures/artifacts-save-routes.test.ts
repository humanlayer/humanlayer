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

import { createUploadApiArtifactProcedure } from '../../src/orpc/api/artifacts/create-upload.effect'
import { upsertApiArtifactProcedure } from '../../src/orpc/api/artifacts/upsert.effect'
import { getArtifactVersionProcedure } from '../../src/orpc/api/artifacts/versions-get.effect'
import { createUploadProcedure } from '../../src/orpc/api/uploads/create.effect'
import { getPresignedUrlProcedure } from '../../src/orpc/api/uploads/get-presigned-url.effect'
import { upsertTextArtifactProcedure } from '../../src/orpc/api/uploads/upsert-text.effect'
import { daemonCreateUploadProcedure } from '../../src/orpc/daemon/artifacts/create-upload'
import { daemonRequestUploadProcedure } from '../../src/orpc/daemon/artifacts/request-upload.effect'
import { daemonSaveUploadProcedure } from '../../src/orpc/daemon/artifacts/save-upload.effect'
import { upsertArtifactProcedure } from '../../src/orpc/daemon/artifacts/upsert'
import { createInMemoryObjectStore } from '../fixtures/object-store'
import { createMockApiAuth, createMockApiContext, createMockDaemonAuth, createMockDaemonContext } from '../mocks'
import { bindProcedureToRuntime, createRuntimeWithTestPostgresLayer } from '../utils/effect-procedure-test-runtime'
import { requireExternalTestServices } from '../utils/external-test-services'
import { createTestDb } from '../utils/test-db'

await requireExternalTestServices()

const sha256 = (bytes: string) => createHash('sha256').update(bytes).digest('hex')

// Every route that saves an artifact goes through one save, so most rules are checked on one route.
describe('saving an artifact', () => {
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
			.values({
				organization_id: organizationId,
				name: 'save routes',
				slug: `save-routes-${randomUUID()}`,
				resource_owner_user_id: owner,
				created_by: owner,
			})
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

	type Save = (
		fileName: string,
		content: string,
		userId?: string,
		contentHash?: string,
	) => Promise<{ artifactId: string }>

	const saveText: Record<string, Save> = {
		'daemon artifacts.upsert': (fileName, content, userId = editor) =>
			call(upsertArtifactProcedure, { taskId, fileName, content }, daemonContext(userId)),
		'api artifacts.upsert': (fileName, content, userId = editor) =>
			call(
				bindProcedureToRuntime(upsertApiArtifactProcedure, effectRuntime),
				{ taskId, fileName, content },
				apiContext(userId),
			),
		'api uploads.upsertText': (fileName, content, userId = editor) =>
			call(
				bindProcedureToRuntime(upsertTextArtifactProcedure, effectRuntime),
				{ taskId, fileName, content },
				apiContext(userId),
			),
	}

	const describeBlob = (fileName: string, bytes: string, contentHash = sha256(bytes)) => ({
		taskId,
		fileName,
		contentType: 'image/png',
		contentHash,
		fileSizeBytes: Buffer.byteLength(bytes),
	})
	const saveBlob: Record<string, Save> = {
		'daemon artifacts.createUpload': async (fileName, bytes, userId = editor, contentHash) => {
			const { uploadUrl, ...saved } = await call(
				daemonCreateUploadProcedure,
				describeBlob(fileName, bytes, contentHash),
				daemonContext(userId),
			)
			store.put(uploadUrl, bytes)
			return saved
		},
		'api artifacts.createUpload': async (fileName, bytes, userId = editor, contentHash) => {
			const { uploadUrl, ...saved } = await call(
				bindProcedureToRuntime(createUploadApiArtifactProcedure, effectRuntime),
				describeBlob(fileName, bytes, contentHash),
				apiContext(userId),
			)
			store.put(uploadUrl, bytes)
			return saved
		},
		'daemon artifacts.saveUpload': async (fileName, bytes, userId = editor, contentHash) => {
			const file = describeBlob(fileName, bytes, contentHash)
			const { uploadUrl, headers } = await call(
				bindProcedureToRuntime(daemonRequestUploadProcedure, effectRuntime),
				file,
				daemonContext(userId),
			)
			store.put(uploadUrl, bytes, headers)
			return call(bindProcedureToRuntime(daemonSaveUploadProcedure, effectRuntime), file, daemonContext(userId))
		},
		'api uploads.create': async (fileName, bytes, userId = editor, contentHash) => {
			const file = describeBlob(fileName, bytes, contentHash)
			const { uploadUrl, headers, storedBy } = await call(
				bindProcedureToRuntime(getPresignedUrlProcedure, effectRuntime),
				{ taskId, fileName, contentType: file.contentType, contentHash: file.contentHash },
				apiContext(userId),
			)
			store.put(uploadUrl, bytes, headers)
			return call(
				bindProcedureToRuntime(createUploadProcedure, effectRuntime),
				{ ...file, storedBy },
				apiContext(userId),
			)
		},
	}
	/** An app that doesn't send the hash with its first call replaces the bytes at the name before it saves. */
	const saveBlobFromOldApp: Save = async (fileName, bytes, userId = editor) => {
		const file = describeBlob(fileName, bytes)
		const { uploadUrl } = await call(
			bindProcedureToRuntime(getPresignedUrlProcedure, effectRuntime),
			{ taskId, fileName, contentType: file.contentType },
			apiContext(userId),
		)
		store.put(uploadUrl, bytes)
		return call(bindProcedureToRuntime(createUploadProcedure, effectRuntime), file, apiContext(userId))
	}

	const readRow = async (artifactId: string) => {
		const [row] = await db.select().from(artifacts).where(eq(artifacts.id, artifactId))
		if (!row) throw new Error('The artifact is gone')
		return row
	}
	const readVersions = (artifactId: string) =>
		db
			.select()
			.from(artifactVersions)
			.where(eq(artifactVersions.artifact_id, artifactId))
			.orderBy(asc(artifactVersions.version_number))
	/** The bytes that the artifact and each of its versions have, oldest first. */
	const readHistory = async (artifactId: string) => {
		const states = [...(await readVersions(artifactId)), await readRow(artifactId)]
		return states.map(({ s3_key, content }) => (s3_key ? store.objects.get(s3_key) : content))
	}
	const nameKey = (fileName: string) => `${organizationId}/${taskId}/${fileName}`
	const blobKey = (bytes: string) => `${organizationId}/${taskId}/blobs/${sha256(bytes)}`
	/** An image as every route stored it before images had history: by its name. */
	const insertLegacyImage = async (fileName: string, bytes: string) => {
		store.objects.set(nameKey(fileName), bytes)
		const [row] = await db
			.insert(artifacts)
			.values({
				task_id: taskId,
				organization_id: organizationId,
				resource_owner_user_id: owner,
				created_by: owner,
				file_name: fileName,
				storage_type: 's3',
				s3_key: nameKey(fileName),
				content: '',
				content_hash: sha256(bytes),
				content_type: 'image/png',
			})
			.returning()
		if (!row) throw new Error('Unable to insert artifact for setup')
		return row.id
	}

	test.each(Object.keys(saveText))(
		'%s creates text owned by the task owner, then keeps it in a version',
		async (route) => {
			const save = saveText[route]!
			const { artifactId } = await save('docs/plan.md', 'first')
			await save('docs/plan.md', 'second')

			expect(await readRow(artifactId)).toMatchObject({
				task_id: taskId,
				organization_id: organizationId,
				resource_owner_user_id: owner,
				storage_type: 'postgres',
				content: 'second',
			})
			expect(await readHistory(artifactId)).toEqual(['first', 'second'])
		},
	)

	test.each(Object.keys(saveBlob))('%s creates an image, then keeps its old bytes in a version', async (route) => {
		const save = saveBlob[route]!
		const { artifactId } = await save('shots/a.png', 'first')
		await save('shots/a.png', 'second')

		expect(await readRow(artifactId)).toMatchObject({
			task_id: taskId,
			resource_owner_user_id: owner,
			storage_type: 's3',
			content_hash: sha256('second'),
		})
		expect(await readHistory(artifactId)).toEqual(['first', 'second'])
	})

	test('a version of an image stored by its name gets a copy that a late upload cannot replace', async () => {
		const artifactId = await insertLegacyImage('a.png', 'legacy')
		await saveBlob['daemon artifacts.saveUpload']!('a.png', 'new')

		const [version] = await readVersions(artifactId)
		expect(version?.s3_key).not.toBe(nameKey('a.png'))
		store.objects.set(nameKey('a.png'), 'replaced')
		expect(await readHistory(artifactId)).toEqual(['legacy', 'new'])

		const { downloadUrl } = await call(
			bindProcedureToRuntime(getArtifactVersionProcedure, effectRuntime),
			{ artifactId, versionId: version?.id ?? '' },
			apiContext(reader),
		)
		expect(store.get(downloadUrl ?? '')).toBe('legacy')
	})

	test('saves nothing when storage cannot copy the bytes of a version', async () => {
		const artifactId = await insertLegacyImage('a.png', 'legacy')
		store.copies.refuse = true
		try {
			await expect(saveBlob['daemon artifacts.saveUpload']!('a.png', 'new')).rejects.toThrow()
		} finally {
			store.copies.refuse = false
		}
		expect((await readRow(artifactId)).s3_key).toBe(nameKey('a.png'))
		expect(await readVersions(artifactId)).toEqual([])
	})

	test('an upload that storage cannot check never replaces bytes stored under their hash', async () => {
		const save = saveBlob['daemon artifacts.createUpload']!
		const { artifactId } = await saveBlob['daemon artifacts.saveUpload']!('a.png', 'real')
		await save('a.png', 'fake', editor, sha256('real'))
		await save('b.png', 'fake', editor, sha256('real'))
		await save(`blobs/${sha256('real')}`, 'fake', editor, 'not-a-sha')
		await save('c.png', 'fake', editor, '../../other')

		expect((await readRow(artifactId)).s3_key).toBe(blobKey('real'))
		expect(store.objects.get(blobKey('real'))).toBe('real')
		for (const key of store.objects.keys()) expect(key.startsWith(`${organizationId}/${taskId}/`)).toBe(true)
	})

	describe('from an app that does not send the hash first', () => {
		test('replaces the bytes at the name in place, and keeps bytes that a newer route stored', async () => {
			const { artifactId } = await saveBlobFromOldApp('a.png', 'first')
			await saveBlobFromOldApp('a.png', 'second')
			expect(await readRow(artifactId)).toMatchObject({ s3_key: nameKey('a.png') })
			// A version would show the new bytes as the old ones.
			expect(await readHistory(artifactId)).toEqual(['second'])

			await saveBlob['daemon artifacts.saveUpload']!('a.png', 'third')
			await saveBlobFromOldApp('a.png', 'fourth')
			expect(await readHistory(artifactId)).toEqual(['second', 'third', 'fourth'])
		})

		test('is refused when a version still has its bytes at the name', async () => {
			const { artifactId } = await saveBlobFromOldApp('a.png', 'first')
			await saveBlob['daemon artifacts.saveUpload']!('a.png', 'second')
			// Versions from before they got keys of their own still use the name.
			await db
				.update(artifactVersions)
				.set({ s3_key: nameKey('a.png') })
				.where(eq(artifactVersions.artifact_id, artifactId))

			await expect(saveBlobFromOldApp('a.png', 'third')).rejects.toMatchObject({ code: 'BAD_REQUEST' })
			expect(await readHistory(artifactId)).toEqual(['first', 'second'])
		})

		test('cannot name a file after the key of a blob', async () => {
			await saveBlob['daemon artifacts.saveUpload']!('a.png', 'real')
			await expect(saveBlobFromOldApp(`blobs/${sha256('real')}`, 'fake')).rejects.toMatchObject({
				code: 'BAD_REQUEST',
			})
			expect(store.objects.get(blobKey('real'))).toBe('real')
		})
	})

	describe.each(Object.keys({ ...saveText, ...saveBlob }))('with %s', (route) => {
		const save: Save = (...args) => ({ ...saveText, ...saveBlob })[route]!(...args)

		// A host moves the file of a deleted artifact to its trash, so a save that left it deleted would lose the file.
		test('takes the artifact out of the trash, with its public link off', async () => {
			const { artifactId } = await save('a.txt', 'first')
			await db
				.update(artifacts)
				.set({ is_deleted: true, share_enabled: true, public_permission: 'view' })
				.where(eq(artifacts.id, artifactId))

			expect((await save('a.txt', 'first')).artifactId).toBe(artifactId)
			expect(await readRow(artifactId)).toMatchObject({
				is_deleted: false,
				share_enabled: false,
				public_permission: 'off',
			})
		})

		test('refuses someone who can only read the task, and a task that is not there', async () => {
			await expect(save('a.txt', 'first', reader)).rejects.toMatchObject({ code: 'FORBIDDEN' })
			await expect(save('a.txt', 'first', 'user_stranger')).rejects.toMatchObject({ code: 'NOT_FOUND' })
			expect(await db.select().from(artifacts).where(eq(artifacts.task_id, taskId))).toEqual([])
		})
	})
})

import { createHash, randomUUID } from 'node:crypto'

import { artifactOperationsLog } from '@humanlayer/db/tables/artifact-operations-log'
import { artifactVersions } from '@humanlayer/db/tables/artifact-versions'
import { artifacts } from '@humanlayer/db/tables/artifacts'
import { organizations } from '@humanlayer/db/tables/organizations'
import { taskUserAcl } from '@humanlayer/db/tables/task-user-acl'
import { tasks } from '@humanlayer/db/tables/tasks'
import { call } from '@orpc/server'
import { asc, eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { hash as ohash } from 'ohash'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { createUploadApiArtifactProcedure } from '../../src/orpc/api/artifacts/create-upload.effect'
import { upsertApiArtifactProcedure } from '../../src/orpc/api/artifacts/upsert.effect'
import { getArtifactVersionProcedure } from '../../src/orpc/api/artifacts/versions-get.effect'
import { listArtifactVersionsProcedure } from '../../src/orpc/api/artifacts/versions-list.effect'
import { createUploadProcedure } from '../../src/orpc/api/uploads/create.effect'
import { getPresignedUrlProcedure } from '../../src/orpc/api/uploads/get-presigned-url.effect'
import { upsertTextArtifactProcedure } from '../../src/orpc/api/uploads/upsert-text.effect'
import { getPresignedUrlV2Procedure } from '../../src/orpc/api/uploads/v2/get-presigned-url.effect'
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

// Each test says what every route that saves an artifact does.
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

	interface TextFile {
		fileName: string
		content: string
		frontmatter?: Record<string, unknown>
		operationType?: 'Write' | 'Edit'
		operationContents?: Record<string, unknown>
	}
	interface Saved {
		artifactId: string
		transactionId: string
		created?: boolean
		versionNumber?: number
		isStaleCopy?: boolean
	}
	/** Only a host can have an old copy of a file that moved, so only its routes say that this isn't one. */
	const staleCopyOf = (route: string) => (route.startsWith('daemon ') ? false : undefined)

	const saveText = {
		'daemon artifacts.upsert': (file: TextFile, userId = editor): Promise<Saved> =>
			call(upsertArtifactProcedure, { taskId, ...file }, daemonContext(userId)),
		'api artifacts.upsert': (file: TextFile, userId = editor): Promise<Saved> =>
			call(
				bindProcedureToRuntime(upsertApiArtifactProcedure, effectRuntime),
				{ taskId, ...file },
				apiContext(userId),
			),
		'api uploads.upsertText': (file: TextFile, userId = editor): Promise<Saved> =>
			call(
				bindProcedureToRuntime(upsertTextArtifactProcedure, effectRuntime),
				{ taskId, fileName: file.fileName, content: file.content },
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
	type SaveBlob = (fileName: string, bytes: string, userId?: string, contentHash?: string) => Promise<Saved>

	/** The URL can't check the bytes, so each of these saves has a key of its own. */
	const saveBlobInOneStep: Record<'daemon artifacts.createUpload' | 'api artifacts.createUpload', SaveBlob> = {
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
	}
	/** These store the bytes under their hash, and then save the row. */
	const saveCheckedBlob: Record<'daemon artifacts.saveUpload' | 'api uploads.create', SaveBlob> = {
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
	/** An app that doesn't send the hash with its first call replaces the bytes before it saves. */
	const saveBlobFromOldApp: SaveBlob = async (fileName, bytes, userId = editor, contentHash) => {
		const file = describeBlob(fileName, bytes, contentHash)
		const { uploadUrl } = await call(
			bindProcedureToRuntime(getPresignedUrlProcedure, effectRuntime),
			{ taskId, fileName, contentType: file.contentType },
			apiContext(userId),
		)
		store.put(uploadUrl, bytes)
		return call(bindProcedureToRuntime(createUploadProcedure, effectRuntime), file, apiContext(userId))
	}
	const saveBlob = { ...saveBlobInOneStep, ...saveCheckedBlob }

	type TextRoute = keyof typeof saveText
	type BlobRoute = keyof typeof saveBlob
	const textRoutes = Object.keys(saveText) as TextRoute[]
	const blobRoutes = Object.keys(saveBlob) as BlobRoute[]
	const oneStepRoutes = Object.keys(saveBlobInOneStep) as Array<keyof typeof saveBlobInOneStep>
	const checkedRoutes = Object.keys(saveCheckedBlob) as Array<keyof typeof saveCheckedBlob>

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

	const nameKey = (fileName: string) => `${organizationId}/${taskId}/${fileName}`
	const blobKey = (bytes: string) => `${organizationId}/${taskId}/blobs/${sha256(bytes)}`

	/** An agent's document has no type or size. A text file that a user attached has both. */
	const textStorage = (route: TextRoute, content: string) => ({
		storage_type: 'postgres',
		s3_key: null,
		content,
		content_hash: ohash(content),
		content_type: route === 'api uploads.upsertText' ? 'text/plain' : null,
		file_size_bytes: route === 'api uploads.upsertText' ? BigInt(Buffer.byteLength(content)) : null,
	})
	const blobStorage = (bytes: string, s3Key: unknown = expect.stringContaining(blobKey(bytes))) => ({
		storage_type: 's3',
		s3_key: s3Key,
		content: '',
		content_hash: sha256(bytes),
		content_type: 'image/png',
		file_size_bytes: BigInt(Buffer.byteLength(bytes)),
	})
	const ownership = async () => {
		const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId))
		return {
			task_id: taskId,
			task_slug: task?.slug,
			organization_id: organizationId,
			resource_owner_user_id: owner,
			created_by: editor,
		}
	}
	/** The bytes that the artifact and each of its versions have, oldest first. */
	const readHistory = async (artifactId: string) => {
		const states = [...(await readVersions(artifactId)), await readRow(artifactId)]
		return states.map(({ s3_key, content }) => (s3_key ? store.objects.get(s3_key) : content))
	}
	/** An image as every route stored it before images had history. */
	const insertLegacyImage = async (fileName: string, bytes: string) => {
		store.objects.set(nameKey(fileName), bytes)
		const [row] = await db
			.insert(artifacts)
			.values({
				...(await ownership()),
				...blobStorage(bytes),
				s3_key: nameKey(fileName),
				file_name: fileName,
			})
			.returning()
		if (!row) throw new Error('Unable to insert artifact for setup')
		return row.id
	}

	describe.each(textRoutes)('as text with %s', (route) => {
		const save = saveText[route]
		const isUpsert = route !== 'api uploads.upsertText'

		test('creates it, owned by the task owner', async () => {
			const saved = await save({ fileName: 'docs/plan.md', content: 'é first', frontmatter: { type: 'plan' } })

			expect(saved).toEqual({
				artifactId: expect.any(String),
				transactionId: expect.stringMatching(/^\d+$/),
				created: true,
				isStaleCopy: staleCopyOf(route),
			})
			expect(await readRow(saved.artifactId)).toMatchObject({
				...(await ownership()),
				...textStorage(route, 'é first'),
				file_name: 'docs/plan.md',
				frontmatter: isUpsert ? { type: 'plan' } : {},
				is_deleted: false,
			})
			expect(await readVersions(saved.artifactId)).toEqual([])
		})

		test('updates it, and adds a version', async () => {
			const first = await save({ fileName: 'plan.md', content: 'first' }, owner)
			const before = await readRow(first.artifactId)
			const second = await save({ fileName: 'plan.md', content: 'second' })

			expect(second).toMatchObject({ artifactId: first.artifactId, created: false })
			expect(second.versionNumber).toBe(isUpsert ? 1 : undefined)
			const row = await readRow(first.artifactId)
			expect(row).toMatchObject({ ...textStorage(route, 'second'), created_by: owner })
			expect(row.last_updated_at).toBeGreaterThanOrEqual(before.last_updated_at)
			expect(await readVersions(first.artifactId)).toMatchObject([
				{ ...(await ownership()), ...textStorage(route, 'first'), version_number: 1, file_name: 'plan.md' },
			])
		})

		test('adds no version for the same content', async () => {
			const first = await save({ fileName: 'plan.md', content: 'same' })
			const second = await save({ fileName: 'plan.md', content: 'same' })

			expect(second).toMatchObject({ artifactId: first.artifactId, created: false })
			expect(second.versionNumber).toBeUndefined()
			expect(await readVersions(first.artifactId)).toEqual([])
		})

		test.each(blobRoutes)('replaces an image from %s, and keeps its bytes', async (blobRoute) => {
			const image = await saveBlob[blobRoute]('data.json', 'image')
			const text = await save({ fileName: 'data.json', content: '{}' })

			expect(text.artifactId).toBe(image.artifactId)
			expect(await readRow(image.artifactId)).toMatchObject(textStorage(route, '{}'))
			expect(await readVersions(image.artifactId)).toMatchObject([blobStorage('image')])
			expect(await readHistory(image.artifactId)).toEqual(['image', '{}'])
		})

		test('keeps or replaces the frontmatter', async () => {
			const first = await saveText['daemon artifacts.upsert']({
				fileName: 'plan.md',
				content: 'first',
				frontmatter: { type: 'plan' },
			})
			await save({ fileName: 'plan.md', content: 'second' })

			expect((await readRow(first.artifactId)).frontmatter).toEqual(isUpsert ? {} : { type: 'plan' })
		})

		test.runIf(isUpsert)('logs the operation, and whether it made a version', async () => {
			const operation = { operationType: 'Write', operationContents: { file_path: '/plan.md' } } as const
			const { artifactId } = await save({ fileName: 'plan.md', content: 'first', ...operation })
			await save({ fileName: 'plan.md', content: 'second', ...operation })
			await save({ fileName: 'plan.md', content: 'third' })

			const rows = await db
				.select()
				.from(artifactOperationsLog)
				.where(eq(artifactOperationsLog.artifact_id, artifactId))
				.orderBy(asc(artifactOperationsLog.created_at), asc(artifactOperationsLog.version_created))
			const columns = await ownership()
			expect(rows).toMatchObject([
				{ ...columns, operation_type: 'Write', version_created: false },
				{ ...columns, operation_contents: { file_path: '/plan.md' }, version_created: true },
			])
		})
	})

	describe.each(blobRoutes)('as bytes with %s', (route) => {
		const save = saveBlob[route]

		test('creates it, owned by the task owner', async () => {
			const saved = await save('shots/a.png', 'first')

			expect(saved).toEqual({
				artifactId: expect.any(String),
				transactionId: expect.stringMatching(/^\d+$/),
				isStaleCopy: staleCopyOf(route),
			})
			expect(await readRow(saved.artifactId)).toMatchObject({
				...(await ownership()),
				...blobStorage('first'),
				file_name: 'shots/a.png',
				frontmatter: {},
				is_deleted: false,
			})
			expect(await readHistory(saved.artifactId)).toEqual(['first'])
		})

		test('overwrites it, and keeps the old bytes in a version', async () => {
			const first = await save('a.png', 'first', owner)
			const second = await save('a.png', 'second')
			await save('a.png', 'third')

			expect(second.artifactId).toBe(first.artifactId)
			expect(await readRow(first.artifactId)).toMatchObject({ ...blobStorage('third'), created_by: owner })
			expect(await readVersions(first.artifactId)).toMatchObject([
				{ ...(await ownership()), ...blobStorage('first'), version_number: 1, file_name: 'a.png' },
				{ ...blobStorage('second'), version_number: 2 },
			])
			expect(await readHistory(first.artifactId)).toEqual(['first', 'second', 'third'])
		})

		test('can go back to content from before', async () => {
			const { artifactId } = await save('a.png', 'first')
			await save('a.png', 'second')
			await save('a.png', 'first')

			expect(await readHistory(artifactId)).toEqual(['first', 'second', 'first'])
		})

		test('adds no version for the same content, and keeps its key', async () => {
			const { artifactId } = await save('a.png', 'same')
			const before = await readRow(artifactId)
			await save('a.png', 'same')

			expect((await readRow(artifactId)).s3_key).toBe(before.s3_key)
			expect(await readHistory(artifactId)).toEqual(['same'])
		})

		test('replaces text, and keeps its frontmatter', async () => {
			const text = await saveText['daemon artifacts.upsert']({
				fileName: 'data.json',
				content: '{}',
				frontmatter: { type: 'plan' },
			})
			const blob = await save('data.json', 'bytes')

			expect(blob.artifactId).toBe(text.artifactId)
			expect(await readRow(text.artifactId)).toMatchObject({
				...blobStorage('bytes'),
				frontmatter: { type: 'plan' },
			})
			expect(await readHistory(text.artifactId)).toEqual(['{}', 'bytes'])
		})

		test('keeps the bytes of an image from before images had history, under a key of their own', async () => {
			const artifactId = await insertLegacyImage('a.png', 'legacy')
			await save('a.png', 'new')

			const [version] = await readVersions(artifactId)
			expect(version).toMatchObject(blobStorage('legacy'))
			expect(version?.s3_key).not.toBe(nameKey('a.png'))
			expect(version?.s3_key).not.toBe(blobKey('legacy'))
			// An app with a URL for the name can still write there.
			store.objects.set(nameKey('a.png'), 'replaced')
			expect(await readHistory(artifactId)).toEqual(['legacy', 'new'])
		})

		test('keeps a version on the key of bytes that it stored, without a copy', async () => {
			const { artifactId } = await save('a.png', 'first')
			const { s3_key } = await readRow(artifactId)
			await save('a.png', 'second')

			expect(await readVersions(artifactId)).toMatchObject([{ s3_key }])
			expect(store.objects.size).toBe(2)
		})

		test('keeps a name key for a version whose bytes never arrived', async () => {
			const artifactId = await insertLegacyImage('a.png', 'legacy')
			store.objects.delete(nameKey('a.png'))
			await save('a.png', 'new')

			expect(await readVersions(artifactId)).toMatchObject([blobStorage('legacy', nameKey('a.png'))])
		})

		test('saves nothing when storage cannot copy the bytes of a version', async () => {
			const artifactId = await insertLegacyImage('a.png', 'legacy')
			store.copies.refuse = true
			try {
				await expect(save('a.png', 'new')).rejects.toThrow()
			} finally {
				store.copies.refuse = false
			}

			expect(await readRow(artifactId)).toMatchObject(blobStorage('legacy', nameKey('a.png')))
			expect(await readVersions(artifactId)).toEqual([])
		})

		test('shows an earlier image to someone who can read the task', async () => {
			const { artifactId } = await save('a.png', 'first')
			await save('a.png', 'second')

			const { archived } = await call(
				bindProcedureToRuntime(listArtifactVersionsProcedure, effectRuntime),
				{ artifactId },
				apiContext(reader),
			)
			expect(archived).toMatchObject([{ versionNumber: 1, storageType: 's3', contentHash: sha256('first') }])
			const version = await call(
				bindProcedureToRuntime(getArtifactVersionProcedure, effectRuntime),
				{ artifactId, versionId: archived[0]?.id ?? '' },
				apiContext(reader),
			)
			expect(version).toMatchObject({ content: '', storageType: 's3' })
			expect(store.get(version.downloadUrl ?? '')).toBe('first')
			expect(new URL(version.downloadUrl ?? '').searchParams.get('contentType')).toBe('image/png')
			expect(JSON.stringify(Object.keys(version))).not.toContain('s3')
		})
	})

	describe.each(oneStepRoutes)('with a URL from %s, which takes any bytes', (route) => {
		const save = saveBlob[route]

		test('keeps a name-based key for a bad hash, until that would erase something', async () => {
			const { artifactId } = await save('a.png', 'first', editor, 'not-a-sha')
			expect(await readRow(artifactId)).toMatchObject({
				...blobStorage('first', nameKey('a.png')),
				content_hash: 'not-a-sha',
			})

			await save('a.png', 'second', editor, sha256('second').toUpperCase())
			await save('a.png', 'third', editor, '../../other')
			expect(await readHistory(artifactId)).toEqual(['first', 'second', 'third'])
			for (const key of store.objects.keys())
				expect(key).toMatch(new RegExp(`^${nameKey('(a.png|blobs/[^/]+)$')}`))
		})

		test('repairs an upload that never arrived', async () => {
			const { artifactId } = await save('a.png', 'bytes')
			store.objects.clear()
			await save('a.png', 'bytes')
			expect(await readHistory(artifactId)).toEqual(['bytes'])
		})

		test.each(checkedRoutes)('never replaces bytes that %s stored under the same hash', async (checkedRoute) => {
			const { artifactId } = await saveBlob[checkedRoute]('a.png', 'real')
			await save('a.png', 'fake', editor, sha256('real'))
			await save('b.png', 'fake', editor, sha256('real'))
			await save(`blobs/${sha256('real')}`, 'fake', editor, 'not-a-sha')

			expect(await readRow(artifactId)).toMatchObject(blobStorage('real', blobKey('real')))
			expect(store.objects.get(blobKey('real'))).toBe('real')
		})
	})

	describe.each(checkedRoutes)('with %s, which stores bytes under their hash', (route) => {
		const save = saveBlob[route]

		test('uses one key for the same bytes in two files', async () => {
			const first = await save('a.png', 'same')
			const second = await save('b.png', 'same')

			expect((await readRow(first.artifactId)).s3_key).toBe(blobKey('same'))
			expect((await readRow(second.artifactId)).s3_key).toBe(blobKey('same'))
		})

		test('takes over content that an older host stored, without a version', async () => {
			const { artifactId } = await saveBlob['daemon artifacts.createUpload']('a.png', 'same')
			await save('a.png', 'same')

			expect((await readRow(artifactId)).s3_key).toBe(blobKey('same'))
			expect(await readHistory(artifactId)).toEqual(['same'])
		})

		test('saves nothing when the bytes have another hash', async () => {
			await expect(save('a.png', 'fake', editor, sha256('real'))).rejects.toThrow('XAmzContentChecksumMismatch')
			expect(store.objects.size).toBe(0)
			expect(await db.select().from(artifacts).where(eq(artifacts.task_id, taskId))).toEqual([])
		})
	})

	test('the checked routes take no other hash for a storage key', async () => {
		const file = describeBlob('a.png', 'bytes', sha256('bytes').toUpperCase())
		const daemon = daemonContext(editor)
		await expect(
			call(bindProcedureToRuntime(daemonRequestUploadProcedure, effectRuntime), file, daemon),
		).rejects.toMatchObject({ code: 'BAD_REQUEST' })
		await expect(
			call(bindProcedureToRuntime(daemonSaveUploadProcedure, effectRuntime), file, daemon),
		).rejects.toMatchObject({ code: 'BAD_REQUEST' })
		await expect(
			call(
				bindProcedureToRuntime(createUploadProcedure, effectRuntime),
				{ ...file, storedBy: 'contentHash' },
				apiContext(editor),
			),
		).rejects.toMatchObject({ code: 'BAD_REQUEST' })

		// The app sends whatever hash it has, and the file is stored by its name.
		const { artifactId } = await saveBlob['api uploads.create']('a.png', 'bytes', editor, 'not-a-sha')
		expect((await readRow(artifactId)).s3_key).toBe(nameKey('a.png'))
	})

	describe('from an app that does not send the hash first', () => {
		test('stores the file by its name, and replaces the bytes in place', async () => {
			const { artifactId } = await saveBlobFromOldApp('a.png', 'first')
			await saveBlobFromOldApp('a.png', 'second')

			expect(await readRow(artifactId)).toMatchObject(blobStorage('second', nameKey('a.png')))
			// A version would show the new bytes as the old ones.
			expect(await readHistory(artifactId)).toEqual(['second'])
		})

		test.each(blobRoutes)('keeps the bytes that %s stored', async (route) => {
			const { artifactId } = await saveBlob[route]('a.png', 'first')
			await saveBlobFromOldApp('a.png', 'second')
			expect(await readHistory(artifactId)).toEqual(['first', 'second'])
		})

		test.each(blobRoutes)('keeps the version when a URL from before %s saved replaces the bytes', async (route) => {
			const { artifactId } = await saveBlobFromOldApp('a.png', 'first')
			const { uploadUrl } = await call(
				bindProcedureToRuntime(getPresignedUrlProcedure, effectRuntime),
				{ taskId, fileName: 'a.png', contentType: 'image/png' },
				apiContext(editor),
			)
			await saveBlob[route]('a.png', 'second')
			store.put(uploadUrl, 'late')

			const [version] = await readVersions(artifactId)
			expect(version).toMatchObject(blobStorage('first'))
			expect(version?.s3_key).not.toBe(nameKey('a.png'))
			const { downloadUrl } = await call(
				bindProcedureToRuntime(getArtifactVersionProcedure, effectRuntime),
				{ artifactId, versionId: version?.id ?? '' },
				apiContext(reader),
			)
			expect(store.get(downloadUrl ?? '')).toBe('first')
			expect(await readHistory(artifactId)).toEqual(['first', 'second'])
		})

		test.each(blobRoutes)('saves again once %s moved the bytes there to a version', async (route) => {
			const { artifactId } = await saveBlobFromOldApp('a.png', 'first')
			await saveBlob[route]('a.png', 'second')
			await saveBlobFromOldApp('a.png', 'third')

			expect(await readHistory(artifactId)).toEqual(['first', 'second', 'third'])
		})

		test.each(blobRoutes)('is refused when a version that %s made before has the bytes there', async (route) => {
			const { artifactId } = await saveBlobFromOldApp('a.png', 'first')
			await saveBlob[route]('a.png', 'second')
			// Versions from before they got keys of their own still use the name.
			await db
				.update(artifactVersions)
				.set({ s3_key: nameKey('a.png') })
				.where(eq(artifactVersions.artifact_id, artifactId))

			const refusal = { code: 'BAD_REQUEST', data: { message: expect.stringContaining('earlier version') } }
			await expect(saveBlobFromOldApp('a.png', 'third')).rejects.toMatchObject(refusal)
			await expect(
				call(
					bindProcedureToRuntime(getPresignedUrlV2Procedure, effectRuntime),
					{ taskId, fileName: 'a.png', contentType: 'image/png' },
					apiContext(editor),
				),
			).rejects.toMatchObject(refusal)
			expect(await readHistory(artifactId)).toEqual(['first', 'second'])
		})

		test('cannot name a file after the key of a blob', async () => {
			await saveBlob['daemon artifacts.saveUpload']('a.png', 'real')
			await expect(saveBlobFromOldApp(`blobs/${sha256('real')}`, 'fake')).rejects.toMatchObject({
				code: 'BAD_REQUEST',
			})
			expect(store.objects.get(blobKey('real'))).toBe('real')
		})
	})

	describe.each([...textRoutes, ...blobRoutes])('with %s', (route) => {
		const save = (fileName: string, content: string, userId = editor) =>
			route in saveText
				? saveText[route as TextRoute]({ fileName, content }, userId)
				: saveBlob[route as BlobRoute](fileName, content, userId)

		test('takes the artifact out of the trash, with its public link off', async () => {
			const { artifactId } = await save('a.txt', 'first')
			await db
				.update(artifacts)
				.set({
					is_deleted: true,
					share_enabled: true,
					public_permission: 'view',
				})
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

	test.each(['daemon artifacts.upsert', 'api artifacts.upsert'] as const)(
		'%s uses the ID that the client picked',
		async (route) => {
			const id = '0197a000-0000-7000-8000-00000000000' + (route === 'api artifacts.upsert' ? '1' : '2')
			const file = { id, fileName: 'plan.md', content: 'first' }
			expect(await saveText[route](file)).toMatchObject({ artifactId: id, created: true })
		},
	)
})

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
import { createUploadProcedure } from '../../src/orpc/api/uploads/create.effect'
import { getPresignedUrlProcedure } from '../../src/orpc/api/uploads/get-presigned-url.effect'
import { upsertTextArtifactProcedure } from '../../src/orpc/api/uploads/upsert-text.effect'
import { daemonCreateUploadProcedure } from '../../src/orpc/daemon/artifacts/create-upload'
import { upsertArtifactProcedure } from '../../src/orpc/daemon/artifacts/upsert'
import { createInMemoryObjectStore } from '../fixtures/object-store'
import { createMockApiAuth, createMockApiContext, createMockDaemonAuth, createMockDaemonContext } from '../mocks'
import { bindProcedureToRuntime, createRuntimeWithTestPostgresLayer } from '../utils/effect-procedure-test-runtime'
import { requireExternalTestServices } from '../utils/external-test-services'
import { createTestDb } from '../utils/test-db'

await requireExternalTestServices()

const sha256 = (bytes: string) => createHash('sha256').update(bytes).digest('hex')

// Six routes save an artifact. Each test says what every one of them does.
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
	}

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
	const saveBlob = {
		'daemon artifacts.createUpload': async (
			fileName: string,
			bytes: string,
			userId = editor,
			contentHash?: string,
		): Promise<Saved> => {
			const { uploadUrl, ...saved } = await call(
				daemonCreateUploadProcedure,
				describeBlob(fileName, bytes, contentHash),
				daemonContext(userId),
			)
			store.put(uploadUrl, bytes)
			return saved
		},
		'api artifacts.createUpload': async (
			fileName: string,
			bytes: string,
			userId = editor,
			contentHash?: string,
		): Promise<Saved> => {
			const { uploadUrl, ...saved } = await call(
				bindProcedureToRuntime(createUploadApiArtifactProcedure, effectRuntime),
				describeBlob(fileName, bytes, contentHash),
				apiContext(userId),
			)
			store.put(uploadUrl, bytes)
			return saved
		},
		'api uploads.create': async (
			fileName: string,
			bytes: string,
			userId = editor,
			contentHash?: string,
		): Promise<Saved> => {
			const file = describeBlob(fileName, bytes, contentHash)
			const { uploadUrl } = await call(
				bindProcedureToRuntime(getPresignedUrlProcedure, effectRuntime),
				{ taskId, fileName, contentType: file.contentType },
				apiContext(userId),
			)
			store.put(uploadUrl, bytes)
			return call(bindProcedureToRuntime(createUploadProcedure, effectRuntime), file, apiContext(userId))
		},
	}

	type TextRoute = keyof typeof saveText
	type BlobRoute = keyof typeof saveBlob
	const textRoutes = Object.keys(saveText) as TextRoute[]
	const blobRoutes = Object.keys(saveBlob) as BlobRoute[]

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

	/** An agent's document has no type or size. A text file that a user attached has both. */
	const textStorage = (route: TextRoute, content: string) => ({
		storage_type: 'postgres',
		s3_key: null,
		content,
		content_hash: ohash(content),
		content_type: route === 'api uploads.upsertText' ? 'text/plain' : null,
		file_size_bytes: route === 'api uploads.upsertText' ? BigInt(Buffer.byteLength(content)) : null,
	})
	const blobStorage = (fileName: string, bytes: string) => ({
		storage_type: 's3',
		s3_key: `${organizationId}/${taskId}/${fileName}`,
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
			is_deleted: false,
		}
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
			})
			expect(await readRow(saved.artifactId)).toMatchObject({
				...(await ownership()),
				...textStorage(route, 'é first'),
				file_name: 'docs/plan.md',
				frontmatter: isUpsert ? { type: 'plan' } : {},
			})
			expect(await readVersions(saved.artifactId)).toEqual([])
		})

		test('updates it', async () => {
			const first = await save({ fileName: 'plan.md', content: 'first' }, owner)
			const before = await readRow(first.artifactId)
			const second = await save({ fileName: 'plan.md', content: 'second' })

			expect(second).toMatchObject({ artifactId: first.artifactId, created: false })
			expect(second.versionNumber).toBe(isUpsert ? 1 : undefined)
			const row = await readRow(first.artifactId)
			expect(row).toMatchObject({ ...textStorage(route, 'second'), created_by: owner })
			expect(row.last_updated_at).toBeGreaterThanOrEqual(before.last_updated_at)
			const versions = await readVersions(first.artifactId)
			expect(versions).toHaveLength(isUpsert ? 1 : 0)
			if (isUpsert) {
				const { task_id, task_slug, organization_id, resource_owner_user_id } = await ownership()
				expect(versions[0]).toMatchObject({
					task_id,
					task_slug,
					organization_id,
					resource_owner_user_id,
					created_by: editor,
					version_number: 1,
					content: 'first',
					content_hash: ohash('first'),
				})
			}
		})

		test('adds no version for the same content', async () => {
			const first = await save({ fileName: 'plan.md', content: 'same' })
			const second = await save({ fileName: 'plan.md', content: 'same' })

			expect(second).toMatchObject({ artifactId: first.artifactId, created: false })
			expect(second.versionNumber).toBeUndefined()
			expect(await readVersions(first.artifactId)).toEqual([])
		})

		test('replaces an image', async () => {
			const image = await saveBlob['daemon artifacts.createUpload']('data.json', 'image')
			const text = await save({ fileName: 'data.json', content: '{}' })

			expect(text.artifactId).toBe(image.artifactId)
			expect(await readRow(image.artifactId)).toMatchObject(textStorage(route, '{}'))
			const versions = await readVersions(image.artifactId)
			expect(versions.map((version) => [version.content, version.content_hash])).toEqual(
				isUpsert ? [['', sha256('image')]] : [],
			)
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
			const { is_deleted: _, ...columns } = await ownership()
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
			})
			const row = await readRow(saved.artifactId)
			expect(row).toMatchObject({
				...(await ownership()),
				...blobStorage('shots/a.png', 'first'),
				file_name: 'shots/a.png',
				frontmatter: {},
			})
			expect(store.objects.get(row.s3_key ?? '')).toBe('first')
		})

		test('overwrites the bytes in place', async () => {
			const first = await save('a.png', 'first', owner)
			const second = await save('a.png', 'second')

			expect(second.artifactId).toBe(first.artifactId)
			expect(await readRow(first.artifactId)).toMatchObject({
				...blobStorage('a.png', 'second'),
				created_by: owner,
			})
			expect(await readVersions(first.artifactId)).toEqual([])
			expect([...store.objects.values()]).toEqual(['second'])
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
				...blobStorage('data.json', 'bytes'),
				frontmatter: { type: 'plan' },
			})
			expect(await readVersions(text.artifactId)).toEqual([])
		})

		test('takes any hash', async () => {
			const { artifactId } = await save('a.png', 'bytes', editor, 'not-a-sha')
			expect(await readRow(artifactId)).toMatchObject({
				...blobStorage('a.png', 'bytes'),
				content_hash: 'not-a-sha',
			})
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
					deleted_at: 1n,
					deleted_by: owner,
					trash_batch_id: randomUUID(),
					share_enabled: true,
					public_permission: 'view',
				})
				.where(eq(artifacts.id, artifactId))

			expect((await save('a.txt', 'first')).artifactId).toBe(artifactId)
			expect(await readRow(artifactId)).toMatchObject({
				is_deleted: false,
				deleted_at: null,
				deleted_by: null,
				trash_batch_id: null,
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

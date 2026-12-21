import { createHash, randomUUID } from 'node:crypto'

import { artifactVersions } from '@humanlayer/db/tables/artifact-versions'
import { artifacts } from '@humanlayer/db/tables/artifacts'
import { organizations } from '@humanlayer/db/tables/organizations'
import { sharedFolders } from '@humanlayer/db/tables/shared-folders'
import { taskUserAcl } from '@humanlayer/db/tables/task-user-acl'
import { tasks } from '@humanlayer/db/tables/tasks'
import { call } from '@orpc/server'
import { and, eq } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { hash as hashText } from 'ohash'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { createUploadApiArtifactProcedure } from '../../src/orpc/api/artifacts/create-upload.effect'
import { deleteArtifactsProcedure } from '../../src/orpc/api/artifacts/delete.effect'
import { getArtifactProcedure } from '../../src/orpc/api/artifacts/get.effect'
import { listArtifactsProcedure } from '../../src/orpc/api/artifacts/list.effect'
import { getArtifactVersionProcedure } from '../../src/orpc/api/artifacts/versions-get.effect'
import { listArtifactVersionsProcedure } from '../../src/orpc/api/artifacts/versions-list.effect'
import { getApiCommentsProcedure } from '../../src/orpc/api/comments/get.effect'
import { shareFolderProcedure } from '../../src/orpc/api/folders/share.effect'
import { unshareFolderProcedure } from '../../src/orpc/api/folders/unshare.effect'
import { getDownloadUrlProcedure } from '../../src/orpc/api/uploads/download-url.effect'
import { daemonApplyArtifactChangesProcedure } from '../../src/orpc/daemon/artifacts/apply-changes.effect'
import { daemonCreateUploadProcedure } from '../../src/orpc/daemon/artifacts/create-upload'
import { getDaemonDownloadUrlProcedure } from '../../src/orpc/daemon/artifacts/download-url'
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
	}, 60_000)

	afterAll(async () => {
		await effectRuntime?.dispose()
		await cleanupTestDb?.()
	}, 30_000)

	beforeEach(async () => {
		sourceTaskId = await insertTask(designer)
		taskId = await insertTask(developer)
		await grant(sourceTaskId, designer, developer, 'read')
		await saveText(sourceTaskId, 'shots/a.md', 'a', designer)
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

	const saveText = async (task: string, fileName: string, content: string, userId = developer) =>
		(await call(upsertArtifactProcedure, { taskId: task, fileName, content }, daemonContext(userId))).artifactId

	interface Share {
		sourceTaskId?: string
		sourcePath?: string
		taskId?: string
		name?: string
	}
	const share = (input: Share = {}, userId = developer) =>
		call(
			bindProcedureToRuntime(shareFolderProcedure, effectRuntime),
			{ sourceTaskId, sourcePath: 'shots', taskId, name: 'design', ...input },
			apiContext(userId),
		)
	const unshare = (name = 'design', userId = developer) =>
		call(bindProcedureToRuntime(unshareFolderProcedure, effectRuntime), { taskId, name }, apiContext(userId))
	const deletePaths = (task: string, paths: string[], userId: string) =>
		call(
			bindProcedureToRuntime(deleteArtifactsProcedure, effectRuntime),
			{ taskId: task, paths },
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

	describe('sharing', () => {
		test('needs read access to the source and edit access to the task', async () => {
			const saved = await share({ sourcePath: 'shots/' })

			expect(await sharesOf(taskId)).toMatchObject([
				{
					id: saved.sharedFolderId,
					organization_id: organizationId,
					name: 'design',
					source_task_id: sourceTaskId,
					source_path: 'shots',
				},
			])
		})

		test('is refused without access to the source, as if the task did not exist', async () => {
			await grant(taskId, developer, stranger, 'edit')
			await expect(share({}, stranger)).rejects.toMatchObject({ code: 'NOT_FOUND' })
			await expect(share({ sourceTaskId: randomUUID() })).rejects.toMatchObject({ code: 'NOT_FOUND' })
			expect(await sharesOf(taskId)).toEqual([])
		})

		test('is refused without edit access to the receiving task', async () => {
			await expect(share({}, designer)).rejects.toMatchObject({ code: 'NOT_FOUND' })
			await grant(taskId, developer, designer, 'read')
			await expect(share({}, designer)).rejects.toMatchObject({ code: 'FORBIDDEN' })
			expect(await sharesOf(taskId)).toEqual([])
		})

		test('is refused when the task already has something of that name, in any case', async () => {
			await saveText(taskId, 'Design/plan.md', 'plan')
			await expect(share()).rejects.toMatchObject({ code: 'BAD_REQUEST' })
			await expect(share({ name: 'other' })).resolves.toBeDefined()
			await expect(share({ name: 'OTHER' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
			expect(await sharesOf(taskId)).toHaveLength(1)
		})

		test('is refused for a folder that the source task shows from another task', async () => {
			await share()
			const third = await insertTask(developer)
			await expect(share({ sourceTaskId: taskId, sourcePath: 'design', taskId: third })).rejects.toMatchObject({
				code: 'BAD_REQUEST',
			})
		})

		test.each(['..', '.trash', 'uploads'])('is refused under the name "%s"', async (name) => {
			await expect(share({ name })).rejects.toBeDefined()
			expect(await sharesOf(taskId)).toEqual([])
		})

		test('and a save at the same moment cannot both take the name', async () => {
			const results = await Promise.allSettled([share(), saveText(taskId, 'design/plan.md', 'plan')])
			expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
			expect((await sharesOf(taskId)).length + (await livePaths(taskId)).length).toBe(1)
		})
	})

	test('stopping needs edit access to the task, and leaves the source alone', async () => {
		await share()
		await grant(taskId, developer, stranger, 'read')
		await expect(unshare('design', stranger)).rejects.toMatchObject({ code: 'FORBIDDEN' })

		await unshare()
		expect(await sharesOf(taskId)).toEqual([])
		expect(await livePaths(sourceTaskId)).toEqual(['shots/a.md'])
		await saveText(taskId, 'design/plan.md', 'plan')
		expect(await livePaths(taskId)).toEqual(['design/plan.md'])
	})

	describe('a shared folder is read-only', () => {
		const bytes = 'picture'
		const image = {
			contentType: 'image/png',
			contentHash: createHash('sha256').update(bytes).digest('hex'),
			fileSizeBytes: bytes.length,
		}
		const saves = {
			'daemon artifacts.upsert': (fileName: string) => saveText(taskId, fileName, 'new'),
			'api artifacts.createUpload': (fileName: string) =>
				call(
					bindProcedureToRuntime(createUploadApiArtifactProcedure, effectRuntime),
					{ taskId, fileName, ...image },
					apiContext(developer),
				),
		}

		test.each(Object.entries(saves))('for %s', async (_route, save) => {
			await share()
			for (const fileName of ['design/a.md', 'design', 'DESIGN/deep/b.md'])
				await expect(save(fileName)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
			expect(await livePaths(taskId)).toEqual([])
			expect(await livePaths(sourceTaskId)).toEqual(['shots/a.md'])
		})

		test('for moves and deletes from a host, which leave it alone and do the rest', async () => {
			const plan = await saveText(taskId, 'plan.md', 'plan')
			const notes = await saveText(taskId, 'notes.md', 'notes')
			await share()
			const [file] = await db.select().from(artifacts).where(eq(artifacts.task_id, sourceTaskId))
			if (!file) throw new Error('The source file is gone')
			const contentHash = hashText(file.content)

			const applied = await call(
				bindProcedureToRuntime(daemonApplyArtifactChangesProcedure, effectRuntime),
				{
					taskId,
					sessionId: randomUUID(),
					moves: [
						{ artifactId: plan, from: 'plan.md', to: 'design/plan.md' },
						{ artifactId: notes, from: 'notes.md', to: 'docs/notes.md' },
						{ artifactId: file.id, from: 'shots/a.md', to: 'mine.md' },
					],
					deletes: [
						{ artifactId: file.id, path: 'design/a.md', contentHash },
						{ artifactId: file.id, path: 'shots/a.md', contentHash },
					],
				},
				daemonContext(developer),
			)

			expect(applied.moved).toEqual([{ artifactId: notes, path: 'docs/notes.md' }])
			expect(applied.deleted).toEqual([])
			expect(await livePaths(taskId)).toEqual(['docs/notes.md', 'plan.md'])
			expect(await livePaths(sourceTaskId)).toEqual(['shots/a.md'])
		})
	})

	test('every way to read a source file checks access to the source task, before and after it is lost', async () => {
		const textId = await saveText(sourceTaskId, 'shots/a.md', 'second', designer)
		const file = { taskId: sourceTaskId, fileName: 'shots/b.png', contentType: 'image/png', contentHash: 'old' }
		const { artifactId: imageId } = await call(
			daemonCreateUploadProcedure,
			{ ...file, fileSizeBytes: 7 },
			daemonContext(designer),
		)
		const [version] = await db.select().from(artifactVersions).where(eq(artifactVersions.artifact_id, textId))
		const versionId = version?.id ?? ''
		await share()
		await grant(taskId, developer, stranger, 'edit')

		const inSource = { taskId: sourceTaskId }
		const reads = {
			'artifacts.get': (userId: string) =>
				call(
					bindProcedureToRuntime(getArtifactProcedure, effectRuntime),
					{ ...inSource, fileName: 'shots/a.md' },
					apiContext(userId),
				),
			'artifacts.list': (userId: string) =>
				call(
					bindProcedureToRuntime(listArtifactsProcedure, effectRuntime),
					{ ...inSource, path: 'shots/' },
					apiContext(userId),
				),
			'artifacts.versions.list': (userId: string) =>
				call(
					bindProcedureToRuntime(listArtifactVersionsProcedure, effectRuntime),
					{ artifactId: textId },
					apiContext(userId),
				),
			'artifacts.versions.get': (userId: string) =>
				call(
					bindProcedureToRuntime(getArtifactVersionProcedure, effectRuntime),
					{ artifactId: textId, versionId },
					apiContext(userId),
				),
			'comments.get': (userId: string) =>
				call(
					bindProcedureToRuntime(getApiCommentsProcedure, effectRuntime),
					{ ...inSource, artifactFilename: 'shots/a.md' },
					apiContext(userId),
				),
			'uploads.downloadUrl': (userId: string) =>
				call(
					bindProcedureToRuntime(getDownloadUrlProcedure, effectRuntime),
					{ artifactId: imageId },
					apiContext(userId),
				),
			'daemon artifacts.downloadUrl': (userId: string) =>
				call(getDaemonDownloadUrlProcedure, { artifactId: imageId }, daemonContext(userId)),
		}

		for (const [route, read] of Object.entries(reads)) {
			await expect(read(developer), route).resolves.toBeDefined()
			await expect(read(stranger), route).rejects.toMatchObject({ code: 'NOT_FOUND' })
		}
		// The receiving task has none of the files, so it can't hand them out either.
		const listed = await call(
			bindProcedureToRuntime(listArtifactsProcedure, effectRuntime),
			{ taskId },
			apiContext(stranger),
		)
		expect(JSON.stringify(listed)).not.toContain('.md')

		await db.delete(taskUserAcl).where(eq(taskUserAcl.task_id, sourceTaskId))
		for (const [route, read] of Object.entries(reads))
			await expect(read(developer), route).rejects.toMatchObject({ code: 'NOT_FOUND' })
	})
})

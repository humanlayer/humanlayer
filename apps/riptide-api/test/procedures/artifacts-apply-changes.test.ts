import { randomUUID } from 'node:crypto'

import { artifactComments } from '@humanlayer/db/tables/artifact-comments'
import { artifactVersions } from '@humanlayer/db/tables/artifact-versions'
import { artifacts } from '@humanlayer/db/tables/artifacts'
import { organizations } from '@humanlayer/db/tables/organizations'
import { taskUserAcl } from '@humanlayer/db/tables/task-user-acl'
import { tasks } from '@humanlayer/db/tables/tasks'
import { call } from '@orpc/server'
import { eq, sql } from 'drizzle-orm'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { hash as hashText } from 'ohash'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'

import { getArtifactProcedure } from '../../src/orpc/api/artifacts/get.effect'
import { restoreArtifactsProcedure } from '../../src/orpc/api/artifacts/restore.effect'
import { upsertApiArtifactProcedure } from '../../src/orpc/api/artifacts/upsert.effect'
import { getApiCommentsProcedure } from '../../src/orpc/api/comments/get.effect'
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
				name: 'apply changes',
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
	/** Stored by its name, as a host that doesn't send a SHA-256 does. */
	const saveImage = async (fileName: string, bytes: string) => {
		const file = {
			taskId,
			fileName,
			contentType: 'image/png',
			contentHash: `old-hash-${bytes}`,
			fileSizeBytes: bytes.length,
		}
		const { artifactId, uploadUrl } = await call(daemonCreateUploadProcedure, file, daemonContext())
		store.put(uploadUrl, bytes)
		return artifactId
	}

	interface Changes {
		moves?: { artifactId: string; from: string; to: string; maybeAt?: string[] }[]
		/** By default the host has the newest content. */
		deletes?: { artifactId: string; path: string; contentHash?: string; maybeAt?: string[] }[]
	}
	const apply = async ({ moves = [], deletes = [] }: Changes, userId = owner, inTask = taskId) => {
		const withHashes = deletes.map(async (entry) => ({
			contentHash: hashText((await readRow(entry.artifactId)).content),
			...entry,
		}))
		return call(
			bindProcedureToRuntime(daemonApplyArtifactChangesProcedure, effectRuntime),
			{ taskId: inTask, sessionId: randomUUID(), moves, deletes: await Promise.all(withHashes) },
			daemonContext(userId),
		)
	}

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
	const nameKey = (fileName: string) => `${organizationId}/${taskId}/${fileName}`
	const versionsOf = (artifactId: string) =>
		db.select().from(artifactVersions).where(eq(artifactVersions.artifact_id, artifactId))
	const open = (fileName: string) =>
		call(bindProcedureToRuntime(getArtifactProcedure, effectRuntime), { taskId, fileName }, apiContext())

	test('a move keeps the ID, comments, public link and versions, and the old name still opens it', async () => {
		const id = await saveText('plan.md', 'first')
		await saveText('plan.md', 'second')
		await db
			.update(artifacts)
			.set({ share_key: 'the-key', share_enabled: true, public_permission: 'comment' })
			.where(eq(artifacts.id, id))
		await db.insert(artifactComments).values({
			organization_id: organizationId,
			resource_owner_user_id: owner,
			task_id: taskId,
			created_by_user_id: owner,
			artifact_id: id,
			content_text: 'Say more here',
		})

		const result = await apply({ moves: [{ artifactId: id, from: 'plan.md', to: 'docs/plan.md' }] })

		expect(result.moved).toEqual([{ artifactId: id, path: 'docs/plan.md' }])
		expect(await readRow(id)).toMatchObject({
			file_name: 'docs/plan.md',
			former_names: ['plan.md'],
			content: 'second',
			share_enabled: true,
			public_permission: 'comment',
		})
		expect(await versionsOf(id)).toHaveLength(1)
		const comments = await call(
			bindProcedureToRuntime(getApiCommentsProcedure, effectRuntime),
			{ taskId, artifactFilename: 'docs/plan.md' },
			apiContext(),
		)
		expect(JSON.stringify(comments)).toContain('Say more here')
		expect(await open('plan.md')).toMatchObject({ content: 'second' })
	})

	test('a moved image keeps its bytes when an older app later uploads to the name it left', async () => {
		const moved = await saveImage('a.png', 'old picture')
		const file = { taskId, fileName: 'a.png', contentType: 'image/png' }
		const { uploadUrl } = await call(
			bindProcedureToRuntime(getPresignedUrlProcedure, effectRuntime),
			file,
			apiContext(),
		)

		await apply({ moves: [{ artifactId: moved, from: 'a.png', to: 'shots/a.png' }] })
		store.put(uploadUrl, 'new picture')
		const { artifactId: added } = await call(
			bindProcedureToRuntime(createUploadProcedure, effectRuntime),
			{ ...file, contentHash: 'new-hash', fileSizeBytes: 11 },
			apiContext(),
		)

		expect(await liveFiles()).toEqual({ 'a.png': added, 'shots/a.png': moved })
		expect(store.objects.get((await readRow(moved)).s3_key ?? '')).toBe('old picture')
		expect(store.objects.get((await readRow(added)).s3_key ?? '')).toBe('new picture')
	})

	test.each(['.trash/a.md', '.Trash/a.md', '.humanlayer-shared-folders.json'])(
		'refuses a save or a move to %s, which hosts keep for themselves',
		async (path) => {
			const id = await saveText('a.md', 'a')
			await expect(saveText(path, 'x')).rejects.toMatchObject({ code: 'BAD_REQUEST' })
			await expect(apply({ moves: [{ artifactId: id, from: 'a.md', to: path }] })).rejects.toMatchObject({
				code: 'BAD_REQUEST',
			})
			expect(await liveFiles()).toEqual({ 'a.md': id })
		},
	)

	test('files can swap names and move in a circle', async () => {
		const ids = Object.fromEntries(
			await Promise.all(
				['a', 'b', 'c', 'd', 'e'].map(async (name) => [name, await saveText(name, name)] as const),
			),
		)
		const move = (from: string, to: string) => ({ artifactId: ids[from] ?? '', from, to })

		await apply({ moves: [move('a', 'b'), move('b', 'a'), move('c', 'd'), move('d', 'e'), move('e', 'c')] })

		expect(await liveFiles()).toEqual({ a: ids.b, b: ids.a, c: ids.e, d: ids.c, e: ids.d })
	})

	test('an image moved onto a taken name becomes a new version there, with bytes of its own', async () => {
		const onto = await saveImage('b', 'what b had')
		const moved = await saveImage('a', 'what a has')

		const result = await apply({ moves: [{ artifactId: moved, from: 'a', to: 'b' }] })

		expect(result.moved).toEqual([{ artifactId: onto, path: 'b' }])
		expect(await liveFiles()).toEqual({ b: onto })
		// The bytes leave a's name, which an older app may still have a URL for.
		const ontoRow = await readRow(onto)
		expect(ontoRow.s3_key).not.toBe(nameKey('a'))
		expect(store.objects.get(ontoRow.s3_key ?? '')).toBe('what a has')
		expect(await versionsOf(onto)).toHaveLength(1)
		expect(await readRow(moved)).toMatchObject({ is_deleted: true })
	})

	test('a name that only a deleted artifact has is free, and that one is restored under another name', async () => {
		const deleted = await saveText('b.md', 'deleted')
		await apply({ deletes: [{ artifactId: deleted, path: 'b.md' }] })
		const moved = await saveText('a.md', 'kept')

		await apply({ moves: [{ artifactId: moved, from: 'a.md', to: 'b.md' }] })
		await call(
			bindProcedureToRuntime(restoreArtifactsProcedure, effectRuntime),
			{ taskId, artifactIds: [deleted] },
			apiContext(),
		)
		expect(await liveFiles()).toEqual({ 'b.md': moved, 'b (2).md': deleted })
	})

	test('keeps a file whose content is newer than what the host deleted', async () => {
		const [edited, other] = [await saveText('edited', 'first'), await saveText('other', 'other')]
		await saveText('edited', 'second')
		const deletes = [
			{ artifactId: edited, path: 'edited', contentHash: hashText('first') },
			{ artifactId: other, path: 'other' },
		]

		expect(await apply({ deletes })).toMatchObject({ deleted: [{ artifactId: other, path: 'other' }] })
		expect(await liveFiles()).toEqual({ edited })
	})

	test('skips entries from a host that is out of date or in another task, and applies the others', async () => {
		const [moved, kept, deleted] = [
			await saveText('moved.md', 'moved'),
			await saveText('kept.md', 'kept'),
			await saveText('deleted.md', 'deleted'),
		]
		await apply({
			moves: [{ artifactId: moved, from: 'moved.md', to: 'now-here.md' }],
			deletes: [{ artifactId: deleted, path: 'deleted.md' }],
		})
		const otherTask = await insertTask()
		const fromOtherTask = await apply({ deletes: [{ artifactId: kept, path: 'kept.md' }] }, owner, otherTask)
		expect(fromOtherTask.deleted).toEqual([])

		const result = await apply({
			moves: [
				{ artifactId: moved, from: 'moved.md', to: 'elsewhere.md' },
				{ artifactId: deleted, from: 'deleted.md', to: 'back.md' },
				{ artifactId: randomUUID(), from: 'unknown.md', to: 'x.md' },
				{ artifactId: kept, from: 'kept.md', to: 'docs/kept.md' },
			],
		})

		expect(result).toMatchObject({ moved: [{ artifactId: kept, path: 'docs/kept.md' }], deleted: [] })
		expect(await liveFiles()).toEqual({ 'now-here.md': moved, 'docs/kept.md': kept })
	})

	test('changes nothing at all when one part fails, or without edit permission', async () => {
		const ids = { 'a.md': await saveText('a.md', 'a'), 'b.md': await saveText('b.md', 'b') }
		const changes = {
			moves: [
				{ artifactId: ids['a.md'], from: 'a.md', to: 'docs/a.md' },
				{ artifactId: ids['b.md'], from: 'b.md', to: 'refused-by-the-database.md' },
			],
		}
		await db.insert(taskUserAcl).values({
			task_id: taskId,
			organization_id: organizationId,
			resource_owner_user_id: owner,
			subject_user_id: reader,
			permission_level: 'read',
			granted_by: owner,
		})
		await expect(apply(changes, reader)).rejects.toMatchObject({ code: 'FORBIDDEN' })

		const rule = sql`file_name <> 'refused-by-the-database.md'`
		await db.execute(sql`alter table artifacts add constraint refuses_a_name check (${rule})`)
		try {
			await expect(apply(changes)).rejects.toThrow()
		} finally {
			await db.execute(sql`alter table artifacts drop constraint refuses_a_name`)
		}
		expect(await liveFiles()).toEqual(ids)
	})

	describe('a stale copy at the name a file left', () => {
		const sendFromHost = (content: string, knownMovedAway?: string[]) =>
			call(upsertArtifactProcedure, { taskId, fileName: 'plan.md', content, knownMovedAway }, daemonContext())

		test('creates nothing, unless the host knows that the artifact moved away', async () => {
			const id = await saveText('plan.md', 'plan')
			await apply({ moves: [{ artifactId: id, from: 'plan.md', to: 'docs/plan.md' }] })
			const before = await readRow(id)

			expect(await sendFromHost('plan')).toMatchObject({ artifactId: id, isStaleCopy: true })
			expect(await readRow(id)).toEqual(before)
			expect(await liveFiles()).toEqual({ 'docs/plan.md': id })

			const saved = await sendFromHost('plan', [id])
			expect(saved).toMatchObject({ created: true, isStaleCopy: false })
			expect(await liveFiles()).toEqual({ 'docs/plan.md': id, 'plan.md': saved.artifactId })
		})

		test('does not bring back a file that was moved and then deleted', async () => {
			const id = await saveText('plan.md', 'plan')
			await apply({ moves: [{ artifactId: id, from: 'plan.md', to: 'docs/plan.md' }] })
			await apply({ deletes: [{ artifactId: id, path: 'docs/plan.md' }] })
			expect(await saveText('plan.md', 'plan')).toBe(id)
			expect(await liveFiles()).toEqual({})
		})

		test('is not what someone saves through the API', async () => {
			const id = await saveText('plan.md', 'plan')
			await apply({ moves: [{ artifactId: id, from: 'plan.md', to: 'docs/plan.md' }] })

			const saved = await call(
				bindProcedureToRuntime(upsertApiArtifactProcedure, effectRuntime),
				{ taskId, fileName: 'plan.md', content: 'plan' },
				apiContext(),
			)
			expect(await liveFiles()).toEqual({ 'docs/plan.md': id, 'plan.md': saved.artifactId })
		})
	})
})

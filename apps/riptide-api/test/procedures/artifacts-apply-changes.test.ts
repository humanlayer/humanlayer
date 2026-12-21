import { createHash, randomUUID } from 'node:crypto'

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

import { createUploadApiArtifactProcedure } from '../../src/orpc/api/artifacts/create-upload.effect'
import { deleteArtifactsProcedure } from '../../src/orpc/api/artifacts/delete.effect'
import { getArtifactProcedure } from '../../src/orpc/api/artifacts/get.effect'
import { restoreArtifactsProcedure } from '../../src/orpc/api/artifacts/restore.effect'
import { upsertApiArtifactProcedure } from '../../src/orpc/api/artifacts/upsert.effect'
import { getApiCommentsProcedure } from '../../src/orpc/api/comments/get.effect'
import { createUploadProcedure } from '../../src/orpc/api/uploads/create.effect'
import { getPresignedUrlProcedure } from '../../src/orpc/api/uploads/get-presigned-url.effect'
import { upsertTextArtifactProcedure } from '../../src/orpc/api/uploads/upsert-text.effect'
import { daemonApplyArtifactChangesProcedure } from '../../src/orpc/daemon/artifacts/apply-changes.effect'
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
	const saveImage = async (fileName: string, bytes: string, contentHash = `old-hash-${bytes}`) => {
		const file = { taskId, fileName, contentType: 'image/png', contentHash, fileSizeBytes: bytes.length }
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
		const withHashes = deletes.map(async (entry) => ({ contentHash: await hashOf(entry.artifactId), ...entry }))
		return call(
			bindProcedureToRuntime(daemonApplyArtifactChangesProcedure, effectRuntime),
			{ taskId: inTask, sessionId: randomUUID(), moves, deletes: await Promise.all(withHashes) },
			daemonContext(userId),
		)
	}
	const hashOf = async (artifactId: string) => {
		const row = await readRow(artifactId)
		return row.storage_type === 's3' ? (row.content_hash ?? '') : hashText(row.content)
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
	/** Where an older app stores a file: by its name. */
	const nameKey = (fileName: string) => `${organizationId}/${taskId}/${fileName}`
	const versionsOf = (artifactId: string) =>
		db.select().from(artifactVersions).where(eq(artifactVersions.artifact_id, artifactId))
	const open = (fileName: string) =>
		call(bindProcedureToRuntime(getArtifactProcedure, effectRuntime), { taskId, fileName }, apiContext())

	test('a move keeps the ID, comments, public link, versions and place in every list', async () => {
		const id = await saveText('plan.md', 'first')
		await saveText('plan.md', 'second')
		await db
			.update(artifacts)
			.set({ share_key: 'the-key', share_enabled: true, public_permission: 'comment', last_updated_at: 1000n })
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

		expect(result).toEqual({
			moved: [{ artifactId: id, path: 'docs/plan.md' }],
			deleted: [],
			transactionId: expect.stringMatching(/^\d+$/),
		})
		expect(await readRow(id)).toMatchObject({
			file_name: 'docs/plan.md',
			former_names: ['plan.md'],
			content: 'second',
			share_key: 'the-key',
			share_enabled: true,
			public_permission: 'comment',
			is_deleted: false,
			last_updated_at: 1000n,
		})
		expect(await versionsOf(id)).toHaveLength(1)
		for (const artifactFilename of ['docs/plan.md', 'plan.md']) {
			const listed = await call(
				bindProcedureToRuntime(getApiCommentsProcedure, effectRuntime),
				{ taskId, artifactFilename },
				apiContext(),
			)
			expect(JSON.stringify(listed)).toContain('Say more here')
			expect(await open(artifactFilename)).toMatchObject({ content: 'second' })
		}
	})

	test('a new a.png after a move changes neither the moved one nor its bytes', async () => {
		const moved = await saveImage('a.png', 'old picture')
		await apply({ moves: [{ artifactId: moved, from: 'a.png', to: 'shots/a.png' }] })

		const added = await saveImage('a.png', 'new picture')

		expect(await liveFiles()).toEqual({ 'a.png': added, 'shots/a.png': moved })
		const [movedRow, addedRow] = [await readRow(moved), await readRow(added)]
		expect(store.objects.get(movedRow.s3_key ?? '')).toBe('old picture')
		expect(store.objects.get(addedRow.s3_key ?? '')).toBe('new picture')
	})

	test('an older app with a URL for the name a file left changes neither the moved one nor its bytes', async () => {
		const moved = await saveImage('a.png', 'old picture')
		expect((await readRow(moved)).s3_key).toBe(nameKey('a.png'))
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
		const [movedRow, addedRow] = [await readRow(moved), await readRow(added)]
		expect(movedRow.s3_key).not.toBe(addedRow.s3_key)
		expect(store.objects.get(movedRow.s3_key ?? '')).toBe('old picture')
		expect(store.objects.get(addedRow.s3_key ?? '')).toBe('new picture')
	})

	test('an artifact whose bytes never arrived keeps its key when it moves', async () => {
		const file = { taskId, fileName: 'a.png', contentType: 'image/png', contentHash: 'never', fileSizeBytes: 5 }
		const { artifactId } = await call(daemonCreateUploadProcedure, file, daemonContext())

		await apply({ moves: [{ artifactId, from: 'a.png', to: 'b.png' }] })

		expect(await readRow(artifactId)).toMatchObject({ file_name: 'b.png', s3_key: nameKey('a.png') })
	})

	test('refuses saves and moves to paths that hosts keep for themselves, and still reads and deletes rows there', async () => {
		const id = await saveText('a.md', 'a')
		for (const path of ['.trash/a.md', '.Trash/a.md', '.humanlayer-shared-folders.json']) {
			await expect(saveText(path, 'x')).rejects.toMatchObject({ code: 'BAD_REQUEST' })
			await expect(apply({ moves: [{ artifactId: id, from: 'a.md', to: path }] })).rejects.toMatchObject({
				code: 'BAD_REQUEST',
			})
		}
		expect(await liveFiles()).toEqual({ 'a.md': id })

		// A row from before the rule.
		await db.update(artifacts).set({ file_name: '.trash/a.md' }).where(eq(artifacts.id, id))
		expect(await open('.trash/a.md')).toMatchObject({ content: 'a' })
		await call(
			bindProcedureToRuntime(deleteArtifactsProcedure, effectRuntime),
			{ taskId, paths: ['.trash/a.md'] },
			apiContext(),
		)
		expect(await liveFiles()).toEqual({})
	})

	test('files can swap names, move in a circle, and take a name that another one leaves', async () => {
		const ids = Object.fromEntries(
			await Promise.all(
				['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(async (name) => [name, await saveText(name, name)] as const),
			),
		)
		const move = (from: string, to: string) => ({ artifactId: ids[from] ?? '', from, to })

		const { moved } = await apply({
			moves: [
				move('a', 'b'),
				move('b', 'a'),
				move('c', 'd'),
				move('d', 'e'),
				move('e', 'c'),
				move('f', 'g'),
				move('g', 'h'),
			],
		})

		expect(moved).toHaveLength(7)
		expect(await liveFiles()).toEqual({
			a: ids.b,
			b: ids.a,
			c: ids.e,
			d: ids.c,
			e: ids.d,
			g: ids.f,
			h: ids.g,
		})
		expect((await readRow(ids.a ?? '')).former_names).toEqual(['a'])
	})

	test.each(['text', 'image'])('onto a name that is taken, %s becomes a new version there', async (kind) => {
		const save = kind === 'text' ? saveText : saveImage
		const onto = await save('b', 'what b had')
		const moved = await save('a', 'what a has')
		const { content_hash, content } = await readRow(moved)

		const result = await apply({ moves: [{ artifactId: moved, from: 'a', to: 'b' }] })

		expect(result.moved).toEqual([{ artifactId: onto, path: 'b' }])
		expect(await liveFiles()).toEqual({ b: onto })
		const ontoRow = await readRow(onto)
		expect(ontoRow).toMatchObject({ content_hash, content })
		// The bytes leave a's name, which an older app may still have a URL for.
		if (kind === 'image') expect(store.objects.get(ontoRow.s3_key ?? '')).toBe('what a has')
		expect(ontoRow.s3_key).not.toBe(nameKey('a'))
		expect(await versionsOf(onto)).toHaveLength(1)
		expect(await readRow(moved)).toMatchObject({ is_deleted: true, file_name: 'a' })
	})

	test('a name that only a deleted artifact has is free, and that one can still be restored', async () => {
		const deleted = await saveText('b.md', 'deleted')
		await apply({ deletes: [{ artifactId: deleted, path: 'b.md' }] })
		const moved = await saveText('a.md', 'kept')

		await apply({ moves: [{ artifactId: moved, from: 'a.md', to: 'b.md' }] })
		expect(await liveFiles()).toEqual({ 'b.md': moved })

		await call(
			bindProcedureToRuntime(restoreArtifactsProcedure, effectRuntime),
			{ taskId, artifactIds: [deleted] },
			apiContext(),
		)
		expect(await liveFiles()).toEqual({ 'b.md': moved, 'b (2).md': deleted })
	})

	test('a move back leaves no trace of the current name in the former ones', async () => {
		const id = await saveText('a.md', 'a')
		await apply({ moves: [{ artifactId: id, from: 'a.md', to: 'b.md' }] })
		await apply({ moves: [{ artifactId: id, from: 'b.md', to: 'a.md' }] })
		expect(await readRow(id)).toMatchObject({ file_name: 'a.md', former_names: ['b.md'] })
	})

	test('deletes everything a scan removed in one call', async () => {
		const ids = [await saveText('a.md', 'a'), await saveText('b.md', 'b')]
		const { deleted } = await apply({
			deletes: [
				{ artifactId: ids[0] ?? '', path: 'a.md' },
				{ artifactId: ids[1] ?? '', path: 'b.md' },
			],
		})
		expect(deleted.map(({ artifactId }) => artifactId)).toEqual(ids)
		expect((await Promise.all(ids.map(readRow))).map((row) => row.is_deleted)).toEqual([true, true])
	})

	test.each(['text', 'image'])('keeps a file whose %s is newer than what the host deleted', async (kind) => {
		const save = kind === 'text' ? saveText : saveImage
		const [edited, other] = [await save('edited', 'first'), await save('other', 'other')]
		const contentHash = await hashOf(edited)
		await save('edited', 'second')
		const deletes = [
			{ artifactId: edited, path: 'edited', contentHash },
			{ artifactId: other, path: 'other' },
		]

		expect(await apply({ deletes })).toMatchObject({ deleted: [{ artifactId: other, path: 'other' }] })
		expect(await liveFiles()).toEqual({ edited })

		const answer = await apply({ deletes: [{ artifactId: edited, path: 'edited' }] })
		expect(answer.deleted).toEqual([{ artifactId: edited, path: 'edited' }])
	})

	test('deletes older text whose stored hash is wrong', async () => {
		const id = await saveText('plan.md', 'plan')
		await db.update(artifacts).set({ content_hash: 'wrong' }).where(eq(artifacts.id, id))
		const { deleted } = await apply({
			deletes: [{ artifactId: id, path: 'plan.md', contentHash: hashText('plan') }],
		})
		expect(deleted).toEqual([{ artifactId: id, path: 'plan.md' }])
	})

	test('skips entries from a host that is out of date, and applies the others', async () => {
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
		expect((await apply({ deletes: [{ artifactId: kept, path: 'kept.md' }] }, owner, otherTask)).deleted).toEqual(
			[],
		)

		const result = await apply({
			moves: [
				{ artifactId: moved, from: 'moved.md', to: 'elsewhere.md' },
				{ artifactId: deleted, from: 'deleted.md', to: 'back.md' },
				{ artifactId: randomUUID(), from: 'unknown.md', to: 'x.md' },
				{ artifactId: kept, from: 'kept.md', to: 'docs/kept.md' },
			],
			deletes: [{ artifactId: moved, path: 'moved.md' }],
		})

		expect(result).toMatchObject({ moved: [{ artifactId: kept, path: 'docs/kept.md' }], deleted: [] })
		expect(await liveFiles()).toEqual({ 'now-here.md': moved, 'docs/kept.md': kept })
	})

	test('finds an artifact where a call whose answer was lost has put it', async () => {
		const ids = [await saveText('a.md', 'a'), await saveText('b.md', 'b'), await saveText('c.md', 'c')] as const
		const [a, b, c] = ids
		await apply({
			moves: [
				{ artifactId: a, from: 'a.md', to: 'docs/a.md' },
				{ artifactId: b, from: 'b.md', to: 'docs/b.md' },
				{ artifactId: c, from: 'c.md', to: 'docs/c.md' },
			],
		})

		const { moved, deleted } = await apply({
			moves: [
				{ artifactId: a, from: 'a.md', to: 'docs/a.md', maybeAt: ['docs/a.md'] },
				{ artifactId: b, from: 'b.md', to: 'deep/b.md', maybeAt: ['docs/b.md', 'deep/b.md'] },
			],
			deletes: [{ artifactId: c, path: 'c.md', maybeAt: ['docs/c.md'] }],
		})
		expect(moved).toHaveLength(2)
		expect(moved).toEqual(
			expect.arrayContaining([
				{ artifactId: a, path: 'docs/a.md' },
				{ artifactId: b, path: 'deep/b.md' },
			]),
		)
		expect(deleted).toEqual([{ artifactId: c, path: 'c.md' }])
		expect(await liveFiles()).toEqual({ 'docs/a.md': a, 'deep/b.md': b })
		expect((await readRow(a)).former_names).toEqual(['a.md'])
	})

	test('changes nothing at all when one part fails, or without edit permission', async () => {
		const ids = {
			'a.md': await saveText('a.md', 'a'),
			'b.md': await saveText('b.md', 'b'),
			'c.md': await saveText('c.md', 'c'),
		}
		const changes = {
			moves: [
				{ artifactId: ids['a.md'], from: 'a.md', to: 'docs/a.md' },
				{ artifactId: ids['b.md'], from: 'b.md', to: 'refused-by-the-database.md' },
			],
			deletes: [{ artifactId: ids['c.md'], path: 'c.md' }],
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

	describe('a stale copy', () => {
		const imageHash = createHash('sha256').update('picture').digest('hex')

		test.each([
			['the same content', 'second'],
			['an earlier version', 'first'],
		])('with %s creates nothing', async (_, content) => {
			const id = await saveText('plan.md', 'first')
			await saveText('plan.md', 'second')
			await apply({ moves: [{ artifactId: id, from: 'plan.md', to: 'docs/plan.md' }] })
			const before = await readRow(id)

			const saved = await call(upsertArtifactProcedure, { taskId, fileName: 'plan.md', content }, daemonContext())

			expect(saved).toMatchObject({ artifactId: id, created: false, isStaleCopy: true })
			expect(await liveFiles()).toEqual({ 'docs/plan.md': id })
			expect(await readRow(id)).toEqual(before)
		})

		test('of an image creates nothing, and an older host can still send the bytes', async () => {
			const id = await saveImage('a.png', 'picture', imageHash)
			await apply({ moves: [{ artifactId: id, from: 'a.png', to: 'shots/a.png' }] })
			const before = await readRow(id)

			expect(await saveImage('a.png', 'picture', imageHash)).toBe(id)
			const file = {
				taskId,
				fileName: 'a.png',
				contentType: 'image/png',
				contentHash: imageHash,
				fileSizeBytes: 7,
			}
			expect(await call(daemonCreateUploadProcedure, file, daemonContext())).toMatchObject({ isStaleCopy: true })
			const { uploadUrl, headers } = await call(
				bindProcedureToRuntime(daemonRequestUploadProcedure, effectRuntime),
				file,
				daemonContext(),
			)
			store.put(uploadUrl, 'picture', headers)
			const saveUpload = bindProcedureToRuntime(daemonSaveUploadProcedure, effectRuntime)
			expect(await call(saveUpload, file, daemonContext())).toMatchObject({ artifactId: id, isStaleCopy: true })

			expect(await readRow(id)).toEqual(before)
			expect(await liveFiles()).toEqual({ 'shots/a.png': id })
		})

		/** Sends a.png through createUpload, or through requestUpload and saveUpload. */
		const sendImage = async (route: 'createUpload' | 'saveUpload', knownMovedAway?: string[]) => {
			const file = {
				taskId,
				fileName: 'a.png',
				contentType: 'image/png',
				contentHash: imageHash,
				fileSizeBytes: 7,
				knownMovedAway,
			}
			if (route === 'createUpload') {
				const { uploadUrl, ...saved } = await call(daemonCreateUploadProcedure, file, daemonContext())
				store.put(uploadUrl, 'picture')
				return saved
			}
			const requestUpload = bindProcedureToRuntime(daemonRequestUploadProcedure, effectRuntime)
			const { uploadUrl, headers } = await call(requestUpload, file, daemonContext())
			store.put(uploadUrl, 'picture', headers)
			return call(bindProcedureToRuntime(daemonSaveUploadProcedure, effectRuntime), file, daemonContext())
		}

		test.each(['upsert', 'createUpload', 'saveUpload'] as const)(
			'is not what a host sends through %s when it knows that the artifact moved away',
			async (route) => {
				const isText = route === 'upsert'
				const fileName = isText ? 'plan.md' : 'a.png'
				const id = isText ? await saveText(fileName, 'plan') : await saveImage(fileName, 'picture', imageHash)
				await apply({ moves: [{ artifactId: id, from: fileName, to: `docs/${fileName}` }] })
				const send = (knownMovedAway?: string[]) =>
					isText
						? call(
								upsertArtifactProcedure,
								{ taskId, fileName, content: 'plan', knownMovedAway },
								daemonContext(),
							)
						: sendImage(route, knownMovedAway)

				expect(await send()).toMatchObject({ artifactId: id, isStaleCopy: true })
				expect(await send([randomUUID()])).toMatchObject({ artifactId: id, isStaleCopy: true })
				const saved = await send([id])

				expect(saved).toMatchObject({ isStaleCopy: false })
				expect(saved.artifactId).not.toBe(id)
				expect(await liveFiles()).toEqual({ [`docs/${fileName}`]: id, [fileName]: saved.artifactId })
				if (!isText) expect(store.objects.get((await readRow(saved.artifactId)).s3_key ?? '')).toBe('picture')
			},
		)

		test('of another artifact that left the path is still caught', async () => {
			const first = await saveText('plan.md', 'first plan')
			await apply({ moves: [{ artifactId: first, from: 'plan.md', to: 'old/plan.md' }] })
			const second = await saveText('plan.md', 'second plan')
			await apply({ moves: [{ artifactId: second, from: 'plan.md', to: 'docs/plan.md' }] })
			const send = (content: string) =>
				call(
					upsertArtifactProcedure,
					{ taskId, fileName: 'plan.md', content, knownMovedAway: [second] },
					daemonContext(),
				)

			expect(await send('first plan')).toMatchObject({ artifactId: first, isStaleCopy: true })
			const saved = await send('second plan')

			expect(saved).toMatchObject({ created: true, isStaleCopy: false })
			expect(await liveFiles()).toEqual({
				'old/plan.md': first,
				'docs/plan.md': second,
				'plan.md': saved.artifactId,
			})
		})

		test('does not bring back a file that was moved and then deleted', async () => {
			const id = await saveText('plan.md', 'plan')
			await apply({ moves: [{ artifactId: id, from: 'plan.md', to: 'docs/plan.md' }] })
			await apply({ deletes: [{ artifactId: id, path: 'docs/plan.md' }] })
			expect(await saveText('plan.md', 'plan')).toBe(id)
			expect(await liveFiles()).toEqual({})
		})

		test('is not what a file with new content is, nor a file that a user uploads', async () => {
			const id = await saveText('plan.md', 'plan')
			await apply({ moves: [{ artifactId: id, from: 'plan.md', to: 'docs/plan.md' }] })

			const upload = { taskId, fileName: 'plan.md', content: 'plan' }
			const uploaded = await call(
				bindProcedureToRuntime(upsertTextArtifactProcedure, effectRuntime),
				upload,
				apiContext(),
			)
			expect(uploaded.artifactId).not.toBe(id)

			await apply({ moves: [{ artifactId: uploaded.artifactId, from: 'plan.md', to: 'other.md' }] })
			const written = await saveText('plan.md', 'something new')
			expect(await liveFiles()).toEqual({
				'docs/plan.md': id,
				'other.md': uploaded.artifactId,
				'plan.md': written,
			})
		})

		test('is not what someone saves through the API, such as with the CLI', async () => {
			const text = await saveText('plan.md', 'plan')
			const image = await saveImage('a.png', 'picture', imageHash)
			await apply({
				moves: [
					{ artifactId: text, from: 'plan.md', to: 'docs/plan.md' },
					{ artifactId: image, from: 'a.png', to: 'shots/a.png' },
				],
			})

			const upserted = await call(
				bindProcedureToRuntime(upsertApiArtifactProcedure, effectRuntime),
				{ taskId, fileName: 'plan.md', content: 'plan' },
				apiContext(),
			)
			const file = {
				taskId,
				fileName: 'a.png',
				contentType: 'image/png',
				contentHash: imageHash,
				fileSizeBytes: 7,
			}
			const { uploadUrl, ...uploaded } = await call(
				bindProcedureToRuntime(createUploadApiArtifactProcedure, effectRuntime),
				file,
				apiContext(),
			)
			store.put(uploadUrl, 'picture')

			expect(upserted).toMatchObject({ created: true })
			expect(await liveFiles()).toEqual({
				'docs/plan.md': text,
				'shots/a.png': image,
				'plan.md': upserted.artifactId,
				'a.png': uploaded.artifactId,
			})
			expect(store.objects.get((await readRow(uploaded.artifactId)).s3_key ?? '')).toBe('picture')
		})
	})

	test('an old name finds the artifact that has the name now before one that had it', async () => {
		const moved = await saveText('a.md', 'moved')
		await apply({ moves: [{ artifactId: moved, from: 'a.md', to: 'b.md' }] })
		expect(await open('a.md')).toMatchObject({ content: 'moved' })
		await saveText('a.md', 'new')
		expect(await open('a.md')).toMatchObject({ content: 'new' })
	})
})

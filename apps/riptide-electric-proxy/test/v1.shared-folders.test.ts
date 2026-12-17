import { randomUUID } from 'node:crypto'

import { and, eq } from 'drizzle-orm'
import { hash } from 'ohash'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import {
	createElectricTestContext,
	createTestUser,
	type ElectricTestContext,
	type LiveQueryWrapped,
	type TestUser,
	waitFor,
	waitForItem,
} from './fixtures'

type Task = Awaited<ReturnType<ElectricTestContext['seedTask']>>

/**
 * What a host or the web app may read about a folder that one task shares with another. Postgres
 * answers the first load and Electric judges each later change, so every rule is checked for both.
 */
describe('shared folders', () => {
	let ctx: ElectricTestContext

	beforeAll(async () => {
		ctx = await createElectricTestContext()
	})

	afterAll(async () => {
		await ctx.shutdown()
	})

	const newUser = (name: string) => createTestUser(`${name}_${randomUUID().slice(0, 8)}`)
	const newTask = (owner: TestUser) =>
		ctx.seedTask({
			name: 'Task',
			resource_owner_user_id: owner.userId,
			organization_id: ctx.defaultOrganization.id,
			created_by: owner.userId,
		})
	const artifactRow = (task: Task, fileName: string, owner = task.resource_owner_user_id) => ({
		task_id: task.id,
		task_slug: task.slug,
		file_name: fileName,
		content: fileName,
		content_hash: hash(fileName),
		resource_owner_user_id: owner ?? '',
		created_by: owner ?? '',
		organization_id: ctx.defaultOrganization.id,
	})
	const addArtifact = (task: Task, fileName: string) => ctx.seedArtifact(artifactRow(task, fileName))
	const grantRead = (task: Task, user: TestUser) =>
		ctx.seedTaskUserAcl({
			task_id: task.id,
			subject_user_id: user.userId,
			organization_id: ctx.defaultOrganization.id,
			resource_owner_user_id: task.resource_owner_user_id ?? '',
			granted_by: task.resource_owner_user_id ?? '',
			permission_level: 'read',
		})
	const revokeRead = (task: Task, user: TestUser) => {
		const { taskUserAcl } = ctx.tables
		return ctx.db
			.delete(taskUserAcl)
			.where(and(eq(taskUserAcl.task_id, task.id), eq(taskUserAcl.subject_user_id, user.userId)))
	}
	const serverFor = (user: TestUser) =>
		ctx.createProxyServer({ user, organization: ctx.defaultOrganization, key: randomUUID() })
	const readShares = (user: TestUser, task?: Task) =>
		ctx.createSharedFoldersCollection({ server: serverFor(user), taskId: task?.id })
	const share = async (source: Task, sourcePath: string, task: Task, name: string) => {
		const [folder] = await ctx.db
			.insert(ctx.tables.sharedFolders)
			.values({
				organization_id: ctx.defaultOrganization.id,
				task_id: task.id,
				name,
				source_task_id: source.id,
				source_path: sourcePath,
				created_by: task.resource_owner_user_id ?? '',
			})
			.returning()
		if (!folder) throw new Error('The folder was not shared')
		return folder
	}
	const pathsIn = (collection: LiveQueryWrapped) =>
		collection.toArray.map((row: { file_name: string }) => row.file_name).sort()

	/** Adds artifacts in one transaction and waits for the last one, so the others had their chance too. */
	const addTogether = (collection: LiveQueryWrapped, rows: ReturnType<typeof artifactRow>[]) =>
		ctx.withElectricSentinel(collection, async (tx) => {
			const added = await tx.insert(ctx.tables.artifacts).values(rows).returning()
			const last = added.at(-1)
			if (!last) throw new Error('Nothing was added')
			return { result: added, sentinelId: last.id }
		})

	// A host loads everything at once, so that it knows when it has every file.
	describe.each(['on-demand', 'eager'] as const)('/v1/tasks/:taskId/artifacts?path=, %s', (syncMode) => {
		const readFolder = (user: TestUser, task: Task, path: string) =>
			ctx.createTaskArtifactsCollection({ server: serverFor(user), taskId: task.id, path, syncMode })

		test.each([
			[
				'screenshots',
				['screenshots2/a.png', 'Screenshots/a.png', 'old/screenshots/a.png', 'screenshots', 'notes.md'],
			],
			['a_b', ['aXb/a.png', 'ab/a.png', 'a/b/a.png']],
			['50%_off', ['50 percent_off/a.png', '50%Xoff/a.png', '50/a.png']],
			['plans/v_1', ['plans/a.png', 'plans/vX1/a.png', 'v_1/a.png']],
			['tidy-up', ['tidy up/a.png', 'tidyup/a.png', 'tidy-up0/a.png', 'tidy-up.md']],
		])('returns only what is in %s, at first and later', async (folder, others) => {
			const owner = newUser('owner')
			const task = await newTask(owner)
			const inside = [`${folder}/a.png`, `${folder}/deep/é.png`]
			for (const path of [...others, ...inside]) await addArtifact(task, path)

			const collection = await readFolder(owner, task, folder)
			await waitFor(() => collection.toArray.length >= inside.length)
			expect(pathsIn(collection)).toEqual(inside.toSorted())

			const later = (path: string) => path.replace(/a\.png$/, 'b.png')
			const added = [...others.filter((path) => later(path) !== path).map(later), `${folder}/b.png`]
			await addTogether(
				collection,
				added.map((path) => artifactRow(task, path)),
			)
			expect(pathsIn(collection)).toEqual([...inside, `${folder}/b.png`].toSorted())
		})

		test('does not return the same folder of another task', async () => {
			const owner = newUser('owner')
			const [task, other] = [await newTask(owner), await newTask(owner)]
			await addArtifact(task, 'shots/a.png')
			await addArtifact(other, 'shots/other.png')

			const collection = await readFolder(owner, task, 'shots')
			await addTogether(collection, [artifactRow(other, 'shots/later.png'), artifactRow(task, 'shots/b.png')])
			expect(pathsIn(collection)).toEqual(['shots/a.png', 'shots/b.png'])
		})

		test('follows a file that is edited, moved out, moved in and deleted', async () => {
			const owner = newUser('owner')
			const task = await newTask(owner)
			const { artifacts } = ctx.tables
			const inside = await addArtifact(task, 'shots/a.png')
			const outside = await addArtifact(task, 'notes/b.png')
			const collection = await readFolder(owner, task, 'shots')
			await waitForItem(collection, inside.id)
			const change = (id: string, columns: Partial<typeof artifacts.$inferInsert>) =>
				ctx.db.update(artifacts).set(columns).where(eq(artifacts.id, id))
			const row = (id: string) => collection.get(id) as typeof artifacts.$inferSelect | undefined

			await change(inside.id, { content: 'new' })
			await waitFor(() => row(inside.id)?.content === 'new')
			await change(outside.id, { file_name: 'shots/b.png' })
			await waitFor(() => collection.has(outside.id))
			await change(inside.id, { file_name: 'old/a.png' })
			await waitFor(() => !collection.has(inside.id))
			await change(outside.id, { is_deleted: true })
			await waitFor(() => row(outside.id)?.is_deleted === true)
		})

		test('returns nothing without access to the task', async () => {
			const [owner, stranger] = [newUser('owner'), newUser('stranger')]
			const task = await newTask(owner)
			await addArtifact(task, 'shots/a.png')

			const collection = await readFolder(stranger, task, 'shots')
			expect(pathsIn(collection)).toEqual([])
			// The stranger may read the last one only, so the others had their chance to arrive.
			await addTogether(collection, [
				artifactRow(task, 'shots/b.png'),
				artifactRow(task, 'shots/own.png', stranger.userId),
			])
			expect(pathsIn(collection)).toEqual(['shots/own.png'])
		})

		test('takes the files away from someone who loses access, and sends none of the later changes', async () => {
			const [owner, reader] = [newUser('owner'), newUser('reader')]
			const task = await newTask(owner)
			const file = await addArtifact(task, 'shots/a.png')
			await grantRead(task, reader)
			const collection = await readFolder(reader, task, 'shots')
			await waitForItem(collection, file.id)

			await revokeRead(task, reader)
			await waitFor(() => !collection.has(file.id))
			await addTogether(collection, [
				artifactRow(task, 'shots/b.png'),
				artifactRow(task, 'shots/own.png', reader.userId),
			])
			expect(pathsIn(collection)).toEqual(['shots/own.png'])

			const again = await readFolder(reader, task, 'shots')
			await waitFor(() => again.toArray.length > 0)
			expect(pathsIn(again)).toEqual(['shots/own.png'])
		})
	})

	describe.each([
		['/v1/tasks/:taskId/shared-folders', (user: TestUser, task: Task) => readShares(user, task)],
		['/v2/shared-folders', (user: TestUser) => readShares(user)],
	])('%s', (_route, read) => {
		test('lists the folders shared with a task to people who can open that task', async () => {
			const [owner, sourceOwner, reader, stranger] = ['owner', 'source', 'reader', 'stranger'].map(newUser) as [
				TestUser,
				TestUser,
				TestUser,
				TestUser,
			]
			const [source, task] = [await newTask(sourceOwner), await newTask(owner)]
			await grantRead(task, reader)
			const folder = await share(source, 'shots', task, 'design')

			const [forOwner, forReader] = [await read(owner, task), await read(reader, task)]
			await waitForItem(forOwner, folder.id)
			await waitForItem(forReader, folder.id)

			const later = await share(source, 'plans', task, 'plans')
			await waitForItem(forOwner, later.id)
			await waitForItem(forReader, later.id)
			await ctx.db.delete(ctx.tables.sharedFolders).where(eq(ctx.tables.sharedFolders.id, folder.id))
			await waitFor(() => !forOwner.has(folder.id) && !forReader.has(folder.id))

			// Losing the task takes its list away. Nothing here depends on access to the source task.
			await revokeRead(task, reader)
			await waitFor(() => !forReader.has(later.id))

			const own = await newTask(stranger)
			const ownFolder = await share(source, 'shots', own, 'mine')
			const forStranger = await read(stranger, own)
			await waitForItem(forStranger, ownFolder.id)
			expect(forStranger.has(later.id)).toBe(false)
			expect(forOwner.has(ownFolder.id)).toBe(false)
		})

		test('lists them to the organization when the task is open to it', async () => {
			const [owner, colleague] = [newUser('owner'), newUser('colleague')]
			const [source, task] = [await newTask(owner), await newTask(owner)]
			const folder = await share(source, 'shots', task, 'design')
			const collection = await read(colleague, task)
			expect(collection.has(folder.id)).toBe(false)

			await ctx.seedTaskOrganizationAcl({
				task_id: task.id,
				organization_id: ctx.defaultOrganization.id,
				resource_owner_user_id: owner.userId,
				granted_by: owner.userId,
				permission_level: 'read',
			})
			await waitForItem(collection, folder.id)
		})
	})

	test('/v1/tasks/:taskId/shared-folders leaves out the folders of your other tasks', async () => {
		const owner = newUser('owner')
		const [source, task, other] = [await newTask(owner), await newTask(owner), await newTask(owner)]
		const folder = await share(source, 'shots', task, 'design')
		const elsewhere = await share(source, 'shots', other, 'design')

		const collection = await readShares(owner, task)
		await waitForItem(collection, folder.id)
		expect(collection.has(elsewhere.id)).toBe(false)
	})
})

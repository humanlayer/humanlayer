import { randomUUID } from 'node:crypto'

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

/** What a host or the web app may read about a folder that one task shares with another. */
describe('shared folders', () => {
	let ctx: ElectricTestContext

	beforeAll(async () => {
		ctx = await createElectricTestContext()
	})

	afterAll(async () => {
		await ctx.shutdown()
	})

	const newUser = (name: string) => createTestUser(`${name}_${randomUUID().slice(0, 8)}`)
	const owned = (by: string) => ({
		organization_id: ctx.defaultOrganization.id,
		resource_owner_user_id: by,
		created_by: by,
	})
	const newTask = (owner: TestUser) => ctx.seedTask({ name: 'Task', ...owned(owner.userId) })
	const artifactRow = (task: Task, file_name: string) => ({
		...owned(task.resource_owner_user_id ?? ''),
		task_id: task.id,
		task_slug: task.slug,
		file_name,
		content: file_name,
		content_hash: hash(file_name),
	})
	const serverFor = (user: TestUser) =>
		ctx.createProxyServer({ user, organization: ctx.defaultOrganization, key: randomUUID() })
	const share = async (source: Task, task: Task, name: string) => {
		const { organization_id, created_by } = owned(task.resource_owner_user_id ?? '')
		const row = { organization_id, created_by, task_id: task.id, name, source_task_id: source.id, source_path: 'a' }
		const [folder] = await ctx.db.insert(ctx.tables.sharedFolders).values(row).returning()
		return folder?.id ?? ''
	}
	const pathsIn = (collection: LiveQueryWrapped) =>
		collection.toArray.map((row: { file_name: string }) => row.file_name).sort()

	// Postgres answers the first load and Electric judges each later change, so the filter is checked for both.
	test.each([
		['screenshots', ['screenshots2/a.png', 'Screenshots/a.png', 'old/screenshots/a.png', 'screenshots']],
		['a_b', ['aXb/a.png', 'a/b/a.png']],
		['50%_off', ['50 percent_off/a.png', '50/a.png']],
	])('/v1/tasks/:taskId/artifacts?path=%s returns only what is in that folder', async (folder, others) => {
		const [owner, inside] = [newUser('owner'), [`${folder}/a.png`, `${folder}/deep/é.png`]]
		const task = await newTask(owner)
		for (const path of [...others, ...inside]) await ctx.seedArtifact(artifactRow(task, path))

		const server = serverFor(owner)
		const collection = await ctx.createTaskArtifactsCollection({ server, taskId: task.id, path: folder })
		await waitFor(() => collection.toArray.length >= inside.length)
		expect(pathsIn(collection)).toEqual(inside.toSorted())

		// One transaction, waiting for its last row, so the others had their chance to arrive.
		const later = [...others.map((path) => `${path}.later`), `${folder}/b.png`].map((path) =>
			artifactRow(task, path),
		)
		await ctx.withElectricSentinel(collection, async (tx) => {
			const added = await tx.insert(ctx.tables.artifacts).values(later).returning()
			return { result: added, sentinelId: added.at(-1)?.id ?? '' }
		})
		expect(pathsIn(collection)).toEqual([...inside, `${folder}/b.png`].toSorted())
	})

	test.each([
		['/v1/tasks/:taskId/shared-folders', true],
		['/v2/shared-folders', false],
	])('%s lists the folders shared with a task only to people who can open that task', async (_route, byTask) => {
		const [owner, stranger] = [newUser('owner'), newUser('stranger')]
		const source = await newTask(newUser('source'))
		const [task, own] = [await newTask(owner), await newTask(stranger)]
		const [folder, ownFolder] = [await share(source, task, 'design'), await share(source, own, 'mine')]
		const read = (user: TestUser, of: Task) =>
			ctx.createSharedFoldersCollection({ server: serverFor(user), taskId: byTask ? of.id : undefined })

		const [forOwner, forStranger] = [await read(owner, task), await read(stranger, own)]
		await waitForItem(forOwner, folder)
		await waitForItem(forStranger, ownFolder)
		expect(forStranger.has(folder)).toBe(false)
		expect(forOwner.has(ownFolder)).toBe(false)
	})
})

import { chmod, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, it, onTestFinished, vi } from 'vitest'

import { ArtifactUploader } from './uploader.ts'

/** By path: what happens to the file right after the next lstat of it, to swap it once the uploader looked. */
const afterLstat = vi.hoisted(() => new Map<string, () => Promise<void>>())

vi.mock('node:fs/promises', async (importOriginal) => {
	const fs = await importOriginal<typeof import('node:fs/promises')>()
	const lstat = (async (...args: Parameters<typeof fs.lstat>) => {
		const stats = await fs.lstat(...args)
		const change = afterLstat.get(String(args[0]))
		afterLstat.delete(String(args[0]))
		await change?.()
		return stats
	}) as typeof fs.lstat
	return { ...fs, default: { ...fs, lstat }, lstat }
})

async function setUp() {
	const folder = await mkdtemp(join(tmpdir(), 'uploader-'))
	onTestFinished(() => rm(folder, { recursive: true, force: true }))
	const sendToCloud = vi.fn(async () => ({ artifactId: 'artifact-1' }) as never)
	const uploader = new ArtifactUploader({
		taskId: 'task-1',
		sessionId: 'session-1',
		backoff: { initialBackoffMs: 60_000, maxBackoffMs: 60_000 }, // another try would time the test out
		log: () => undefined,
		upsert: sendToCloud,
		createUpload: sendToCloud,
		operationFor: ({ path }) => ({ type: 'Write', contents: { file_path: path } }),
		findSaved: async () => undefined,
		save: async (_file, _version, upload) => upload(async () => undefined),
	})
	onTestFinished(() => uploader.close())
	const file = { name: 'plan.md', path: join(folder, 'plan.md') }
	await writeFile(file.path, 'the task file')
	return { folder, file, uploader, sendToCloud }
}

it('never sends what a link points to, when the link replaces the file after the uploader checked it', async () => {
	const { folder, file, uploader, sendToCloud } = await setUp()
	await writeFile(join(folder, 'secret'), 'not a task file')
	afterLstat.set(file.path, async () => {
		await rm(file.path)
		await symlink(join(folder, 'secret'), file.path)
	})

	expect(await uploader.send(file)).toMatchObject({ status: 'refused' })
	expect(afterLstat.size).toBe(0) // the swap happened
	expect(sendToCloud).not.toHaveBeenCalled()
})

it('refuses a file in a linked folder that leads out of the task folder', async () => {
	const { folder, uploader, sendToCloud } = await setUp()
	const outside = await setUp()
	await symlink(outside.folder, join(folder, 'linked'), 'dir')

	const file = { name: 'linked/plan.md', path: join(folder, 'linked', 'plan.md') }
	expect(await uploader.send(file)).toMatchObject({ status: 'refused' })
	expect(sendToCloud).not.toHaveBeenCalled()
})

it.skipIf(process.getuid?.() === 0)('fails a file it cannot read without another try', async () => {
	const { file, uploader, sendToCloud } = await setUp()
	await chmod(file.path, 0o000)

	expect(await uploader.send(file)).toMatchObject({ status: 'failed' })
	expect(sendToCloud).not.toHaveBeenCalled()
})

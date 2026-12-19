// A file that becomes a link between the uploader's check and its read. `lstat` is wrapped so that a
// test can swap the file right after the uploader looked at it.

import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { ArtifactUploader } from './uploader.ts'

/** By path: what happens to the file right after the next lstat of it. */
const afterLstat = vi.hoisted(() => new Map<string, () => Promise<void>>())

vi.mock('node:fs/promises', async (importOriginal) => {
	const fs = await importOriginal<typeof import('node:fs/promises')>()
	const lstat = (async (...args: Parameters<typeof fs.lstat>) => {
		const stats = await fs.lstat(...args)
		const path = String(args[0])
		const change = afterLstat.get(path)
		afterLstat.delete(path)
		await change?.()
		return stats
	}) as typeof fs.lstat
	return { ...fs, default: { ...fs, lstat }, lstat }
})

async function makeFolder() {
	const folder = await mkdtemp(join(tmpdir(), 'uploader-link-swap-'))
	onTestFinished(() => rm(folder, { recursive: true, force: true }))
	return folder
}

/** Records what would reach the cloud. */
function makeUploader() {
	const sent: string[] = []
	const uploader = new ArtifactUploader({
		taskId: 'task-1',
		sessionId: 'session-1',
		backoff: { initialBackoffMs: 1, maxBackoffMs: 1 },
		log: () => undefined,
		upsert: async ({ content }) => {
			sent.push(content)
			return { artifactId: 'artifact-1' } as never
		},
		createUpload: async ({ contentHash }) => {
			sent.push(contentHash)
			return { artifactId: 'artifact-1', uploadUrl: 'http://127.0.0.1:9/storage' } as never
		},
		operationFor: ({ path }) => ({ type: 'Write', contents: { file_path: path } }),
		findSaved: async (_file, version) => {
			sent.push(`hash ${await version.hash()}`)
			return undefined
		},
		save: (_file, _version, upload) => upload(async () => undefined),
		classify: () => ({ kind: 'skip' }),
	})
	onTestFinished(() => uploader.close())
	return { uploader, sent }
}

describe('a file that becomes a link after the uploader checked it', () => {
	it.each(['plan.md', 'shot.png'])('is not read through the link: %s', async (name) => {
		const folder = await makeFolder()
		const secret = join(folder, 'secret.txt')
		await writeFile(secret, 'not a task file')
		const path = join(folder, name)
		await writeFile(path, 'the task file')
		afterLstat.set(path, async () => {
			await rm(path)
			await symlink(secret, path)
		})
		const { uploader, sent } = makeUploader()

		expect(await uploader.send({ name, path })).toEqual({
			status: 'refused',
			reason: 'it is a link, and links are not followed',
		})
		expect(sent).toEqual([])
	})
})

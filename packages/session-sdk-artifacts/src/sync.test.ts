import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { type ArtifactHost, ArtifactSync, type LedgerEntry, taskFolder } from './sync.ts'

async function makeHost() {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'artifact-sync-')))
	onTestFinished(() => rm(root, { recursive: true, force: true }))
	const cwd = join(root, 'repo')
	const store = join(root, 'store')
	const outside = join(root, 'outside')
	await Promise.all([mkdir(cwd), mkdir(store), mkdir(outside)])
	const upserted: string[] = []
	const logs: string[] = []
	const ledger: Record<string, LedgerEntry> = {}
	const controller = new AbortController()
	onTestFinished(() => controller.abort())
	const host: ArtifactHost = {
		channel: 'local',
		taskId: 'task-1',
		sessionId: 'session-1',
		cwd,
		store,
		signal: controller.signal,
		ledger: () => ledger,
		save: () => undefined,
		note: () => undefined,
		warn: () => undefined,
		log: (line) => void logs.push(line),
		daemonCall: async (_channel, path, body) => {
			if (path === 'artifacts/upsert') upserted.push((body as { fileName: string }).fileName)
			return { artifactId: 'artifact-1' } as never
		},
	}
	return { host, cwd, store, outside, upserted, logs }
}

describe('ArtifactSync', () => {
	it('does not send a file reached through a linked folder', async () => {
		const { host, cwd, store, outside, upserted, logs } = await makeHost()
		await writeFile(join(store, 'plan.md'), '# Plan')
		await writeFile(join(outside, 'secret.md'), '# Not a task file')
		await symlink(outside, join(store, 'linked'), 'dir')

		const folder = taskFolder(cwd, 'task')
		const sync = new ArtifactSync(host, folder)
		onTestFinished(() => sync.close())
		sync.touched({ path: join(folder, 'linked', 'secret.md') })
		await sync.flush(5_000)
		await sync.flush(5_000) // the touch is queued by now, so this drains it

		expect(upserted).toEqual(['plan.md'])
		expect(logs).toContain('task file linked/secret.md skipped: it is reached through a link')
	})

	/** The daemon's list of the folders it keeps for other tasks. Its name and format are shared with the daemon. */
	const SHARED_FOLDERS_LIST = '.humanlayer-shared-folders.json'

	it('does not send a file in a folder that the daemon lists as shared, nor the list', async () => {
		const { host, cwd, store, upserted, logs } = await makeHost()
		await writeFile(join(store, 'plan.md'), '# Plan')
		await mkdir(join(store, 'design', 'icons'), { recursive: true })
		await writeFile(join(store, 'design', 'colors.md'), 'blue')
		await writeFile(join(store, 'design', 'icons', 'close.md'), '<svg/>')
		await mkdir(join(store, 'designs'))
		await writeFile(join(store, 'designs', 'mine.md'), 'mine')
		await writeFile(join(store, SHARED_FOLDERS_LIST), JSON.stringify({ folders: ['design'] }))

		const folder = taskFolder(cwd, 'task')
		const sync = new ArtifactSync(host, folder)
		onTestFinished(() => sync.close())
		sync.touched({ path: join(folder, 'design', 'colors.md') })
		await sync.flush(5_000)
		await sync.flush(5_000)

		expect(upserted.sort()).toEqual(['designs/mine.md', 'plan.md'])
		expect(logs).toContain('task file design/colors.md skipped: it is in a folder shared from another task')
	})

	it('takes a list that cannot be read as no shared folders', async () => {
		const { host, cwd, store, upserted } = await makeHost()
		await mkdir(join(store, 'design'))
		await writeFile(join(store, 'design', 'colors.md'), 'blue')
		await writeFile(join(store, SHARED_FOLDERS_LIST), '{"folders": ["design"')

		const sync = new ArtifactSync(host, taskFolder(cwd, 'task'))
		onTestFinished(() => sync.close())
		await sync.flush(5_000)

		expect(upserted).toEqual(['design/colors.md'])
	})
})

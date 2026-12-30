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
		log: () => undefined,
		daemonCall: async (_channel, path, body) => {
			if (path === 'artifacts/upsert') upserted.push((body as { fileName: string }).fileName)
			return { artifactId: 'artifact-1' } as never
		},
	}
	return { host, cwd, store, outside, upserted }
}

describe('ArtifactSync', () => {
	/** Scans the task folder, and sends `touched` as a tool call would. */
	async function syncAll(host: ArtifactHost, cwd: string, touched: string) {
		const folder = taskFolder(cwd, 'task')
		const sync = new ArtifactSync(host, folder)
		onTestFinished(() => sync.close())
		sync.touched({ path: join(folder, touched) })
		await sync.flush(5_000)
		await sync.flush(5_000) // the touch is queued by now, so this drains it
	}

	it('does not send a file reached through a linked folder, and scans past link loops', async () => {
		const { host, cwd, store, outside, upserted } = await makeHost()
		await writeFile(join(store, 'plan.md'), '# Plan')
		await mkdir(join(store, 'notes'))
		await writeFile(join(store, 'notes', 'idea.md'), 'idea')
		await writeFile(join(outside, 'secret.md'), '# Not a task file')
		await symlink(outside, join(store, 'linked'), 'dir')
		await symlink(store, join(store, 'notes', 'loop'), 'dir')

		await syncAll(host, cwd, 'linked/secret.md')

		expect(upserted.sort()).toEqual(['notes/idea.md', 'plan.md'])
	})

	it('does not send a file in a folder that the daemon lists as shared, nor the list', async () => {
		const { host, cwd, store, upserted } = await makeHost()
		await writeFile(join(store, 'plan.md'), '# Plan')
		await mkdir(join(store, 'design'))
		await writeFile(join(store, 'design', 'colors.md'), 'blue')
		await mkdir(join(store, 'designs'))
		await writeFile(join(store, 'designs', 'mine.md'), 'mine')
		// The daemon's list of the folders it keeps for other tasks. Its name and format are shared with the daemon.
		await writeFile(join(store, '.humanlayer-shared-folders.json'), JSON.stringify({ folders: ['design'] }))

		await syncAll(host, cwd, 'design/colors.md')

		expect(upserted.sort()).toEqual(['designs/mine.md', 'plan.md'])
	})
})

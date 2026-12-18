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
})

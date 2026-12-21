import { mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { ArtifactCloud, type Host } from '../../helpers/artifact-cloud'
import { createUniqueTempDir } from '../../helpers/concurrency'

// Scans also look in the task's storage folder under homedir(). Keep them out of the real one.
const testHome = vi.hoisted(async () => {
	const { mkdtemp } = await import('node:fs/promises')
	const { tmpdir } = await vi.importActual<typeof import('node:os')>('node:os')
	const { join } = await import('node:path')
	return mkdtemp(join(tmpdir(), 'sync-manager-scans-home-'))
})
vi.mock('node:os', async (importOriginal) => {
	const os = await importOriginal<typeof import('node:os')>()
	const home = await testHome
	return { ...os, default: { ...os, homedir: () => home }, homedir: () => home }
})
afterAll(async () => rm(await testHome, { recursive: true, force: true }))

let root: string
let cloud: ArtifactCloud
let host: Host

beforeEach(async () => {
	root = await createUniqueTempDir('sync-manager-scans-test')
	cloud = new ArtifactCloud()
	cloud.save('plan.md', 'the plan')
	cloud.save('notes.md', 'some notes')
	host = await cloud.addHost(join(root, 'host'))
})

afterEach(async () => {
	await host.settle()
	await rm(root, { recursive: true, force: true })
})

const unchanged = { 'plan.md': 'artifact-1: the plan', 'notes.md': 'artifact-2: some notes' }

describe('before the server says whether it can move and delete artifacts', () => {
	test('a move and a delete wait, and happen once it says it can', async () => {
		host.canMoveArtifacts = undefined
		const { changes } = await host.agent('mv plan.md moved.md && rm notes.md')
		expect([cloud.files, cloud.applied, changes]).toEqual([unchanged, [], { moved: [], deleted: [] }])

		host.canMoveArtifacts = true
		const later = await host.agent('true')
		expect(cloud.files).toEqual({ 'moved.md': 'artifact-1: the plan' })
		expect(later.changes).toMatchObject({ moved: [{ from: 'plan.md', to: 'moved.md' }], deleted: ['notes.md'] })
	})

	test('files that vanished are forgotten once it says it cannot, as before', async () => {
		host.canMoveArtifacts = undefined
		await host.agent('rm plan.md')
		host.canMoveArtifacts = false
		await host.agent('true')
		expect([cloud.files, cloud.applied]).toEqual([unchanged, []])
		cloud.save('plan.md', 'the plan, again')
		await host.settle()
		expect(await host.exists('plan.md')).toBe(true)
	})
})

describe('a file whose upload keeps failing for the same reason', () => {
	test('is mentioned once, though it changes, until it reaches the cloud', async () => {
		cloud.refuseUpload = (fileName) => (fileName === 'progress.md' ? new Error('connection reset') : undefined)
		const first = await host.agent('echo one >> progress.md')
		const second = await host.agent('echo two >> progress.md')
		expect([first.failed, second.failed]).toEqual([
			[{ fileName: 'progress.md', reason: 'connection reset', willRetry: true }],
			[],
		])

		cloud.refuseUpload = () => undefined
		await host.agent('echo three >> progress.md')
		cloud.refuseUpload = (fileName) => (fileName === 'progress.md' ? new Error('connection reset') : undefined)
		const again = await host.agent('echo four >> progress.md')
		expect(again.failed).toEqual([{ fileName: 'progress.md', reason: 'connection reset', willRetry: true }])
	})
})

describe('a file in a folder that a link inside the task folder leads to', () => {
	test('is not sent by a hook, nor by the scan after a command', async () => {
		const outside = join(root, 'ssh')
		await mkdir(outside)
		await writeFile(join(outside, 'id_rsa.md'), 'a private key')
		await symlink(outside, join(host.path, 'keys'), 'dir')

		const file = { name: 'keys/id_rsa.md', path: join(host.path, 'keys', 'id_rsa.md') }
		expect(await host.addSession().send(file, { type: 'Read', contents: { file_path: file.path } })).toEqual({
			status: 'refused',
			reason: 'it is reached through a link, and links are not followed',
		})
		await host.agent('true')
		expect(cloud.files).toEqual(unchanged)
	})
})

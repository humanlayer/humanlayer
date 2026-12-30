import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'

import { folderNotes } from '@/lib/artifact-sync-utils'

import { ArtifactCloud, type Host } from '../../../helpers/artifact-cloud'
import { createUniqueTempDir } from '../../../helpers/concurrency'

// Scans also look in the task's storage folder under homedir(). Keep them out of the real one.
const testHome = vi.hoisted(async () => {
	const { mkdtemp } = await import('node:fs/promises')
	const { tmpdir } = await vi.importActual<typeof import('node:os')>('node:os')
	const { join } = await import('node:path')
	return mkdtemp(join(tmpdir(), 'moves-and-deletes-home-'))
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
	root = await createUniqueTempDir('moves-and-deletes-test')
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

test('a moved file keeps its artifact, and a removed one is deleted in the cloud', async () => {
	cloud.save('old.md', 'old')
	const { changes } = await host.agent('mkdir docs && mv plan.md docs/ && rm old.md')

	expect(changes).toMatchObject({ moved: [{ from: 'plan.md', to: 'docs/plan.md' }], deleted: ['old.md'] })
	expect(cloud.files).toEqual({ 'docs/plan.md': 'artifact-1: the plan', 'notes.md': 'artifact-2: some notes' })
	expect(await host.files()).toEqual({ 'docs/plan.md': 'the plan', 'notes.md': 'some notes' })
})

test('a new case for a name is a move of the same artifact, even with an edit', async () => {
	await host.agent('mv plan.md Plan.md && printf " grows" >> Plan.md')
	expect(cloud.files).toEqual({ 'Plan.md': 'artifact-1: the plan grows', 'notes.md': 'artifact-2: some notes' })
})

test('removing the whole task folder deletes nothing, and the files come back', async () => {
	await host.agent('rm -r "$PWD"')
	expect(cloud.files).toEqual(unchanged)
	expect(await host.files()).toEqual({ 'plan.md': 'the plan', 'notes.md': 'some notes' })
})

test('a file is not deleted while the edited copy that replaces it cannot be uploaded', async () => {
	cloud.refuseUpload = (fileName) =>
		fileName === 'edited.md' ? Object.assign(new Error('no'), { status: 403 }) : undefined
	await host.agent('mv plan.md edited.md && echo more >> edited.md')
	expect(cloud.files).toEqual(unchanged)

	cloud.refuseUpload = () => undefined
	await host.agent('echo more >> edited.md')
	expect(cloud.files).toEqual({
		'edited.md': 'artifact-3: the planmore\nmore\n',
		'notes.md': 'artifact-2: some notes',
	})
})

test('an edit that a newer version from the cloud replaced is in the trash, and the next agent hears where', async () => {
	await host.shell('echo mine >> plan.md') // no scan yet, so the cloud doesn't have it
	cloud.save('plan.md', 'their plan')
	await host.settle()
	expect(await host.files()).toEqual({ 'plan.md': 'their plan', 'notes.md': 'some notes' })
	expect(await readFile(join(host.path, '.trash/plan.md'), 'utf8')).toBe('the planmine\n')

	const notes = folderNotes(await host.agent('ls', host.addSession()))
	expect(notes.join('\n')).toContain('- plan.md (your version is now .trash/plan.md)')
	expect(cloud.files).toEqual({ 'plan.md': 'artifact-1: their plan', 'notes.md': 'artifact-2: some notes' })
})

test('moves and deletes wait until the server says that it can do them', async () => {
	host.canMoveArtifacts = undefined
	await host.agent('mv plan.md moved.md && rm notes.md')
	expect(cloud.files).toEqual(unchanged)

	host.canMoveArtifacts = true
	await host.agent('true')
	expect(cloud.files).toEqual({ 'moved.md': 'artifact-1: the plan' })
})

test('a delete whose answer was lost, and that the agent undid, is undone in the cloud too', async () => {
	cloud.isHanging = true
	const { changes } = await host.agent('rm plan.md')
	expect(changes.failure?.willRetry).toBe(true)
	await host.agent('printf "the plan" > plan.md')

	cloud.isHanging = false
	cloud.applyLate() // the request that timed out arrives after all
	await host.settle()
	await host.scan()

	expect(cloud.files).toEqual(unchanged)
	expect(await host.files()).toEqual({ 'plan.md': 'the plan', 'notes.md': 'some notes' })
})

test('moves and deletes wait for the last running command on the host to end', async () => {
	const other = host.addSession()
	other.commandStarted('slow')
	await host.agent('mv plan.md docs.md')
	expect(cloud.files).toEqual(unchanged)

	other.commandEnded('slow')
	await host.scan({ manager: other })
	expect(cloud.files).toEqual({ 'docs.md': 'artifact-1: the plan', 'notes.md': 'artifact-2: some notes' })
})

test('a file that a link in the task folder leads to is not sent by a hook, nor by a scan', async () => {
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

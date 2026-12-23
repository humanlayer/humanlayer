import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest'

import { ArtifactCloud, type Host } from '../../../helpers/artifact-cloud'
import { createUniqueTempDir } from '../../../helpers/concurrency'

// Scans also look in the task's storage folder under homedir(). Keep them out of the real one.
const testHome = vi.hoisted(async () => {
	const { mkdtemp } = await import('node:fs/promises')
	const { tmpdir } = await vi.importActual<typeof import('node:os')>('node:os')
	const { join } = await import('node:path')
	return mkdtemp(join(tmpdir(), 'shared-folders-home-'))
})
vi.mock('node:os', async (importOriginal) => {
	const os = await importOriginal<typeof import('node:os')>()
	const home = await testHome
	return { ...os, default: { ...os, homedir: () => home }, homedir: () => home }
})
afterAll(async () => rm(await testHome, { recursive: true, force: true }))

let root: string
/** The task that a folder comes from, and the one that gets it as `design`. */
let source: ArtifactCloud
let cloud: ArtifactCloud
let host: Host

beforeEach(async () => {
	root = await createUniqueTempDir('shared-folders-test')
	;[source, cloud] = [new ArtifactCloud(), new ArtifactCloud()]
	source.save('tokens/colors.txt', 'blue')
	source.save('tokens/icons/close.md', '<svg/>')
	cloud.save('plan.md', 'the plan')
	cloud.save('notes.md', 'some notes')
	host = await cloud.addHost(join(root, 'host'))
	await cloud.share('design', source, 'tokens')
})

afterEach(async () => {
	await host.settle()
	await rm(root, { recursive: true, force: true })
})

const own = { 'plan.md': 'the plan', 'notes.md': 'some notes' }
const shared = { 'design/colors.txt': 'blue', 'design/icons/close.md': '<svg/>' }
const ownInCloud = { 'plan.md': 'artifact-1: the plan', 'notes.md': 'artifact-2: some notes' }
const sharedInCloud = { 'tokens/colors.txt': 'artifact-1: blue', 'tokens/icons/close.md': 'artifact-2: <svg/>' }

/** Nothing that happens on this host may change the source, or save a shared file in this task. */
const expectCloudUnchanged = () => {
	expect(source.files).toEqual(sharedInCloud)
	expect(cloud.files).toEqual(ownInCloud)
}
const readTrash = (name: string) => readFile(join(host.path, '.trash', name), 'utf8').catch(() => undefined)

test('a shared folder arrives read-only and follows its source', async () => {
	const modeOf = async (name: string) => (await stat(join(host.path, name))).mode & 0o777
	expect(await host.files()).toEqual({ ...own, ...shared })
	expect(await modeOf('design/colors.txt')).toBe(0o444)

	source.save('tokens/colors.txt', 'red')
	source.move('tokens/icons/close.md', 'icons/close.md')
	await host.settle()
	expect(await host.files()).toEqual({ ...own, 'design/colors.txt': 'red' })
	expect(await modeOf('design/colors.txt')).toBe(0o444)
})

test('an agent’s write to a shared file is undone, its version kept in the trash, and it hears where the source is', async () => {
	const { synced, sharedNotes } = await host.agent('chmod +w design/colors.txt && printf green > design/colors.txt')

	expect(await host.files()).toEqual({ ...own, ...shared })
	expect(await readTrash('design/colors.txt')).toBe('green')
	expect(synced).toEqual([])
	expect(sharedNotes.join('\n')).toContain(`tokens/ in the task "Design system" (${source.taskId})`)
	expectCloudUnchanged()
})

test('a file of this task that is moved into a shared folder goes back, and is not deleted', async () => {
	const { changes, sharedNotes } = await host.agent('mv plan.md design/')

	expect(await host.files()).toEqual({ ...own, ...shared })
	expect(changes).toMatchObject({ moved: [], deleted: [] })
	expect(sharedNotes.join('\n')).toContain('- design/plan.md is plan.md again')
	expectCloudUnchanged()
})

test('when the share ends its files go away, and what an agent made there stays or is in the trash', async () => {
	await host.shell('printf mine > design/mine.txt && chmod +w design/colors.txt && printf green > design/colors.txt')
	await cloud.unshare('design')

	expect(await host.files()).toEqual({ ...own, 'design/mine.txt': 'mine' })
	expect(await readTrash('design/colors.txt')).toBe('green')
	await host.scan()
	expect(cloud.files).toEqual({ ...ownInCloud, 'design/mine.txt': 'artifact-3: mine' })
	expect(source.files).toEqual(sharedInCloud)
})

test('the list of shared folders that the plugins read follows the share, is kept, and is never sent', async () => {
	// Its name and format are shared with the session SDK, which skips the folders it names.
	const list = () =>
		readFile(join(host.path, '.humanlayer-shared-folders.json'), 'utf8').then(JSON.parse, () => undefined)
	expect(await list()).toEqual({ folders: ['design'] })

	await host.agent(`printf '{"folders":[]}' > .humanlayer-shared-folders.json`)
	expect(await list()).toEqual({ folders: ['design'] })
	expectCloudUnchanged()

	await cloud.unshare('design')
	expect(await list()).toBeUndefined()
})

test('a link in place of a shared folder is replaced, and nothing is written through it', async () => {
	const outside = join(root, 'outside')
	await mkdir(outside)
	await writeFile(join(outside, 'colors.txt'), 'theirs')
	await host.agent(`rm -rf design && ln -s '${outside}' design`)

	expect(await host.files()).toEqual({ ...own, ...shared })
	expect(await readdir(outside)).toEqual(['colors.txt'])
	expect(await readFile(join(outside, 'colors.txt'), 'utf8')).toBe('theirs')
})

import { chmod, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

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

/** The disk tells these apart only on some systems, and the cases below are about the others. */
const isOneFileInAnyCase = async () => {
	await writeFile(join(root, 'Case.txt'), '')
	return readFile(join(root, 'case.txt')).then(
		() => true,
		() => false,
	)
}

describe('an agent reorganizes its files', () => {
	test('one command moves and deletes, in one call', async () => {
		cloud.save('old.md', 'old')
		const { changes } = await host.agent('mkdir docs && mv plan.md docs/ && rm old.md')

		expect(cloud.files).toEqual({ 'docs/plan.md': 'artifact-1: the plan', 'notes.md': 'artifact-2: some notes' })
		expect(cloud.applied).toHaveLength(1)
		expect(changes).toMatchObject({ moved: [{ from: 'plan.md', to: 'docs/plan.md' }], deleted: ['old.md'] })
		expect(await host.files()).toEqual({ 'docs/plan.md': 'the plan', 'notes.md': 'some notes' })
	})

	test('files swap names', async () => {
		await host.agent('mv plan.md tmp && mv notes.md plan.md && mv tmp notes.md')
		expect(cloud.files).toEqual({ 'plan.md': 'artifact-2: some notes', 'notes.md': 'artifact-1: the plan' })
		expect(await host.files()).toEqual({ 'plan.md': 'some notes', 'notes.md': 'the plan' })
	})

	test('a moved file that is edited later stays the same artifact', async () => {
		await host.agent('mv plan.md roadmap.md')
		await host.agent('echo more >> roadmap.md')
		await host.agent('mv roadmap.md plan.md')
		expect(cloud.files).toMatchObject({ 'plan.md': 'artifact-1: the planmore\n' })
	})

	test('onto a name that is taken, the artifact with that name gets a new version', async () => {
		await host.agent('mv plan.md notes.md')
		expect(cloud.files).toEqual({ 'notes.md': 'artifact-2: the plan' })
		expect(await host.files()).toEqual({ 'notes.md': 'the plan' })
	})

	test('a moved and edited file is a new one, and the old one goes to the trash', async () => {
		await host.agent('mv plan.md roadmap.md && echo more >> roadmap.md')
		expect(cloud.files).toEqual({
			'roadmap.md': 'artifact-3: the planmore\n',
			'notes.md': 'artifact-2: some notes',
		})
	})

	test('a file can be deleted and written again, with and without a scan in between', async () => {
		await host.agent('rm plan.md')
		expect(Object.keys(cloud.files)).toEqual(['notes.md'])
		await host.agent('printf "the plan" > plan.md')
		expect(cloud.files).toEqual(unchanged)
		expect(await host.exists('plan.md')).toBe(true)

		await host.agent('rm plan.md && printf "the plan" > plan.md')
		expect(cloud.files).toEqual(unchanged)
	})

	test('the late row of its own delete does not take away a file that was written again', async () => {
		host.isOffline = true
		await host.agent('rm plan.md')
		await host.shell('printf "the plan" > plan.md')
		await host.catchUp()
		expect(await host.exists('plan.md')).toBe(true)
		await host.scan()
		expect(cloud.files).toEqual(unchanged)
	})

	test('a patch can move and delete files too', async () => {
		await host.shell('mv plan.md docs.md && rm notes.md')
		await host.scan({ editedPaths: ['docs.md'] })
		expect(cloud.files).toEqual({ 'docs.md': 'artifact-1: the plan' })
	})

	test('a file can be deleted before its row comes back from the cloud', async () => {
		host.isOffline = true
		await host.agent('echo scratch > scratch.md')
		await host.agent('rm scratch.md')
		await host.catchUp()
		expect(cloud.files).toEqual(unchanged)
		expect(await host.exists('scratch.md')).toBe(false)
	})
})

describe('nothing is deleted', () => {
	afterEach(() => {
		for (const { deletes } of cloud.applied) expect(deletes).toEqual([])
	})

	test.each([
		['is missing', 'rm -r "$PWD"'],
		['was recreated', 'rm -r "$PWD" && mkdir "$PWD"'],
	])('when the task folder %s. Everything is downloaded again', async (_, command) => {
		await host.agent(command)
		expect(cloud.files).toEqual(unchanged)
		expect(await host.files()).toEqual({ 'plan.md': 'the plan', 'notes.md': 'some notes' })

		await host.agent('mv plan.md roadmap.md')
		expect(cloud.files).toMatchObject({ 'roadmap.md': 'artifact-1: the plan' })
	})

	test('when the folder was recreated with a new version in it, which is saved', async () => {
		await host.agent('rm -r "$PWD" && mkdir "$PWD" && echo new > "$PWD/plan.md"')
		expect(cloud.files).toEqual({ ...unchanged, 'plan.md': 'artifact-1: new\n' })
		expect(await host.files()).toEqual({ 'plan.md': 'new\n', 'notes.md': 'some notes' })
	})

	test('when the folder is removed while the moves and deletes are on their way to the cloud', async () => {
		let uploads = 0
		cloud.refuseUpload = () => {
			uploads++
			return undefined
		}
		const scanning = host.agent('rm notes.md && echo new > new.md')
		await vi.waitFor(() => expect(uploads).toBe(1))
		await rm(host.path, { recursive: true })
		await scanning
		expect(cloud.files).toEqual({ ...unchanged, 'new.md': 'artifact-3: new\n' })
	})

	test('when a folder cannot be read', async () => {
		await host.agent('mkdir docs && echo a > docs/a.md && echo b > b.md')
		cloud.applied.length = 0
		const before = cloud.files
		await chmod(join(host.path, 'docs'), 0o000)
		try {
			await host.agent('rm plan.md').catch(() => undefined)
		} finally {
			await chmod(join(host.path, 'docs'), 0o755)
		}
		expect(cloud.files).toEqual(before)
	})

	test('when a file comes back within the scan, as when a program writes it again', async () => {
		const scanning = host.agent('rm plan.md')
		await new Promise((resolve) => setTimeout(resolve, 200))
		await writeFile(join(host.path, 'plan.md'), 'the plan')
		await scanning
		expect(cloud.files).toEqual(unchanged)
	})

	test('when the daemon restarted between the command and the scan. The files come back', async () => {
		await host.shell('rm plan.md && mv notes.md moved.md')
		await host.restart()
		await host.scan()
		expect(cloud.files).toEqual({ ...unchanged, 'moved.md': 'artifact-3: some notes' })
		expect(await host.files()).toMatchObject({ 'plan.md': 'the plan', 'notes.md': 'some notes' })
	})

	test('when the server cannot do it. The files come back with their next row', async () => {
		const other = await cloud.addHost(join(root, 'other'), { canMoveArtifacts: false })
		await other.agent('rm plan.md')
		expect([cloud.files, cloud.applied]).toEqual([unchanged, []])
		cloud.save('plan.md', 'the plan')
		await other.settle()
		expect(await other.exists('plan.md')).toBe(true)
	})

	test('when the cloud has a newer version than the file that was removed', async () => {
		host.isOffline = true
		cloud.save('plan.md', 'a newer plan')
		host.isOffline = false
		// The host knows the row, but the file it replaces is gone already.
		await host.shell('rm plan.md')
		await host.catchUp()
		await host.scan()
		expect(cloud.files).toMatchObject({ 'plan.md': 'artifact-1: a newer plan' })
		expect(await host.files()).toMatchObject({ 'plan.md': 'a newer plan' })
	})

	test('when the file is still under the older rpi/ path', async () => {
		const older = join(root, 'host', 'worktree', 'rpi', 'tasks', 'two-hosts')
		await mkdir(older, { recursive: true })
		await writeFile(join(older, 'plan.md'), 'the plan')
		await host.agent('rm plan.md')
		await writeFile(join(older, 'other.md'), 'only there')
		await host.scan()
		await host.scan()
		expect(cloud.files).toMatchObject({ ...unchanged, 'other.md': expect.stringContaining('only there') })
	})

	test('when an edit outlived its deleted artifact and is then removed', async () => {
		await host.shell('echo edited >> plan.md')
		cloud.delete('plan.md')
		cloud.applied.length = 0
		await host.settle()
		await host.agent('rm plan.md')
		expect(cloud.files).toEqual({ 'notes.md': 'artifact-2: some notes' })
	})

	test('when the scan was stopped', async () => {
		const controller = new AbortController()
		await host.shell('rm plan.md')
		const scanning = host.scan({ signal: controller.signal })
		controller.abort()
		await scanning
		expect(cloud.files).toEqual(unchanged)
	})
})

describe('when something fails', () => {
	const refusal = (status: number) => Object.assign(new Error('no'), { status })

	test('a delete waits while the edited copy of the file cannot be uploaded', async () => {
		cloud.refuseUpload = (fileName) => (fileName === 'edited.md' ? refusal(403) : undefined)
		await host.agent('mv plan.md edited.md && echo more >> edited.md')
		expect(cloud.files).toEqual(unchanged)
		await host.agent('ls')
		expect(cloud.files).toEqual(unchanged)

		cloud.refuseUpload = () => undefined
		await host.agent('echo more >> edited.md')
		expect(cloud.files).toEqual({
			'edited.md': 'artifact-3: the planmore\nmore\n',
			'notes.md': 'artifact-2: some notes',
		})
	})

	test('a file that already failed before does not stop a later delete', async () => {
		cloud.refuseUpload = (fileName) => (fileName === 'secret.md' ? refusal(403) : undefined)
		await host.agent('echo x > secret.md')
		await host.agent('rm plan.md')
		expect(cloud.files).toEqual({ 'notes.md': 'artifact-2: some notes' })
	})

	test('the next scan tries the same moves and deletes again, and the agent hears about it once', async () => {
		cloud.refuseChanges = refusal(503)
		const { changes } = await host.agent('mv plan.md docs.md && rm notes.md')
		expect(changes.failure).toEqual({ reason: 'no', willRetry: true })
		expect((await host.scan()).changes.failure).toBeUndefined()
		expect(cloud.files).toEqual(unchanged)

		cloud.refuseChanges = undefined
		await host.scan()
		expect(cloud.files).toEqual({ 'docs.md': 'artifact-1: the plan' })
	})

	test('moves that the server refuses become uploads, and nothing is deleted', async () => {
		cloud.refuseChanges = refusal(400)
		const { changes } = await host.agent('mv plan.md docs.md && rm notes.md')
		expect(changes.failure).toEqual({ reason: 'no', willRetry: false })
		cloud.refuseChanges = undefined
		await host.scan()
		expect(cloud.files).toEqual({ ...unchanged, 'docs.md': 'artifact-3: the plan' })
	})

	test('an agent that writes while the cloud is answering loses nothing', async () => {
		cloud.beforeChanges = () => writeFile(join(host.path, 'plan.md'), 'written meanwhile')
		await host.agent('rm plan.md')
		expect(await host.files()).toMatchObject({ 'plan.md': 'written meanwhile' })
		await host.scan()
		expect(cloud.files).toMatchObject({ 'plan.md': 'artifact-1: written meanwhile' })
	})
})

describe('two sessions on one host', () => {
	test('both scan after the same command, and it counts once', async () => {
		await host.shell('mv plan.md docs.md && rm notes.md')
		await Promise.all([host.scan(), host.scan()])
		expect(cloud.files).toEqual({ 'docs.md': 'artifact-1: the plan' })
		expect(cloud.applied).toHaveLength(1)
	})

	test('a row that replaces a file during a scan is not a delete', async () => {
		const scanning = host.agent('rm notes.md')
		cloud.save('plan.md', 'from elsewhere')
		await scanning
		expect(cloud.files).toEqual({ 'plan.md': 'artifact-1: from elsewhere' })
		expect(await host.files()).toEqual({ 'plan.md': 'from elsewhere' })
	})
})

describe('names that the disk treats as one', () => {
	test('a new case is a move', async () => {
		await host.agent('mv plan.md Plan.md')
		expect(cloud.files).toEqual({ 'Plan.md': 'artifact-1: the plan', 'notes.md': 'artifact-2: some notes' })
		expect((await readdir(host.path)).sort()).toEqual(['Plan.md', 'notes.md'].sort())
	})

	test('a new case with an edit never leaves two artifacts for one file', async () => {
		await host.agent('mv plan.md Plan.md && printf " grows" >> Plan.md')
		await host.scan()
		const files = Object.entries(cloud.files).filter(([name]) => name.toLowerCase() === 'plan.md')
		expect(files).toHaveLength(1)
		expect(files[0]?.[1]).toContain('the plan grows')
	})

	test('one file that stands for two artifacts deletes neither', async () => {
		if (!(await isOneFileInAnyCase())) return
		cloud.save('Plan.md', 'the other plan')
		await host.settle()
		await host.agent('rm plan.md')
		expect(Object.keys(cloud.files).sort()).toEqual(['Plan.md', 'notes.md', 'plan.md'])
	})

	test.each([
		['NFC', 'NFD'],
		['NFD', 'NFC'],
	])('a name saved as %s and found as %s is the same file', async (saved, found) => {
		const name = 'Café résumé.md'
		// The file was there before its row, so the disk keeps the form it was created with.
		await writeFile(join(host.path, name.normalize(found)), 'same')
		cloud.save(name.normalize(saved), 'same')
		await host.settle()
		await host.scan()
		const names = Object.keys(cloud.files).filter((file) => file.normalize('NFC') === name.normalize('NFC'))
		// A disk that tells the two forms apart has two files.
		expect(names.length).toBe((await readdir(host.path)).filter((file) => file.startsWith('Caf')).length)

		if (names.length > 1) return
		await host.agent('for file in Caf*; do echo more >> "$file"; done')
		await host.agent('mkdir docs && mv Caf* docs/menu.md')
		expect(cloud.files).toMatchObject({ 'docs/menu.md': 'artifact-3: samemore\n' })
		await host.agent('rm docs/menu.md')
		expect(cloud.files).toEqual(unchanged)
	})
})

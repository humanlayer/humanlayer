import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { ArtifactData } from '@/collections/types'
import { hashText, moveFolderInto, moveToTrash } from '@/lib/task-folder/files'
import { TaskFolder } from '@/lib/task-folder/task-folder'

import { ArtifactCloud, type Host } from '../../../helpers/artifact-cloud'
import { createUniqueTempDir } from '../../../helpers/concurrency'

// Scans also look in the task's storage folder under homedir(). Keep them out of the real one.
const testHome = vi.hoisted(async () => {
	const { mkdtemp } = await import('node:fs/promises')
	const { tmpdir } = await vi.importActual<typeof import('node:os')>('node:os')
	const { join } = await import('node:path')
	return mkdtemp(join(tmpdir(), 'task-folder-home-'))
})
vi.mock('node:os', async (importOriginal) => {
	const os = await importOriginal<typeof import('node:os')>()
	const home = await testHome
	return { ...os, default: { ...os, homedir: () => home }, homedir: () => home }
})
afterAll(async () => rm(await testHome, { recursive: true, force: true }))

const sha256 = (content: string) => createHash('sha256').update(content).digest('hex')

let root: string
let folder: TaskFolder
/** S3 objects by artifact ID. */
const bucket = new Map<string, string>()

const storagePath = () => join(root, 'artifacts', 'task')
const recordPath = () => join(root, 'artifact-records', 'task.json')
const pathOf = (name: string) => join(storagePath(), name)
const read = (name: string) => readFile(pathOf(name), 'utf8')

const openTaskFolder = () =>
	new TaskFolder({ storagePath: storagePath(), recordPath: recordPath() }, async (row) => {
		return `data:application/octet-stream,${encodeURIComponent(bucket.get(row.id) ?? '')}`
	})

/** What a daemon restart does: the record is all that is left. */
async function restart(): Promise<void> {
	await folder.flush()
	folder = openTaskFolder()
}

async function write(name: string, content: string): Promise<void> {
	await mkdir(dirname(pathOf(name)), { recursive: true })
	await writeFile(pathOf(name), content)
}

const textRow = (name: string, content: string, change: Partial<ArtifactData> = {}) =>
	({
		id: `artifact-${name}`,
		file_name: name,
		content,
		content_hash: hashText(content),
		storage_type: 'postgres',
		is_deleted: false,
		...change,
	}) as ArtifactData

function s3Row(name: string, content: string): ArtifactData {
	bucket.set(`artifact-${name}`, content)
	return textRow(name, '', { content_hash: sha256(content), storage_type: 's3' })
}

const save = (name: string, content: string, upload = async () => ({ artifactId: `artifact-${name}` })) =>
	folder.save(name, hashText(content), upload)

/** Writes a file and saves it, as an agent's Write tool and its hook do. */
async function writeAndSave(name: string, content: string): Promise<void> {
	await write(name, content)
	await save(name, content)
}

const refused = async () => Promise.reject(new Error('refused'))

/** A save whose row the server keeps, though file storage refuses the bytes. */
async function saveWithoutBytes(name: string, content: string): Promise<void> {
	const upload = folder.save(name, sha256(content), async (rowSaved) => {
		await rowSaved(`artifact-${name}`)
		throw new Error('HTTP 403')
	})
	await expect(upload).rejects.toThrow('HTTP 403')
}

const compare = (rows: ArtifactData[]) =>
	folder.compare({ listNames: async () => ({ names: new Set<string>(), unreadable: [] }), listRows: () => rows })

beforeEach(async () => {
	root = await createUniqueTempDir('task-folder-test')
	await mkdir(storagePath(), { recursive: true })
	bucket.clear()
	folder = openTaskFolder()
})

afterEach(async () => {
	await folder.flush()
	await rm(root, { recursive: true, force: true })
})

describe('bytes the cloud does not have', () => {
	test('survive a restart and stay uploadable when the row arrives', async () => {
		await write('shot.png', 'pixels')
		await saveWithoutBytes('shot.png', 'pixels')
		const row = s3Row('shot.png', 'pixels')
		await folder.applyRow(row)
		await restart()

		expect(await read('shot.png')).toBe('pixels')
		expect(await folder.findSaved('shot.png', pathOf('shot.png'), () => row)).toBeUndefined()
	})

	test('are not deleted in the cloud when the file is removed here', async () => {
		await write('shot.png', 'pixels')
		await saveWithoutBytes('shot.png', 'pixels')
		await rm(pathOf('shot.png'))

		expect((await compare([s3Row('shot.png', 'pixels')]))?.diff.deletes).toEqual([])
	})

	test('an edit that failed to upload is not replaced by an older row after a restart', async () => {
		await writeAndSave('notes.md', 'v1')
		await write('notes.md', 'v2')
		await expect(save('notes.md', 'v2', refused)).rejects.toThrow()
		await restart()

		await folder.applyRow(textRow('notes.md', 'v1'))

		expect(await read('notes.md')).toBe('v2')
	})

	test('a late echo of this host’s earlier save changes nothing', async () => {
		await writeAndSave('notes.md', 'v1')
		await writeAndSave('notes.md', 'v2')

		await folder.applyRow(textRow('notes.md', 'v1'))

		expect(await read('notes.md')).toBe('v2')
	})

	test('an edit back to the content before this host’s last save is an edit too', async () => {
		await writeAndSave('notes.md', 'v1')
		await writeAndSave('notes.md', 'v2')
		await write('notes.md', 'v1')

		const olderRow = textRow('notes.md', 'v1')
		expect(await folder.findSaved('notes.md', pathOf('notes.md'), () => olderRow)).toBeUndefined()
	})

	test('text that is not UTF-8 goes to the trash before a newer row replaces it', async () => {
		const latin1 = Buffer.from('café', 'latin1')
		await write('notes.md', '')
		await writeFile(pathOf('notes.md'), latin1)
		await save('notes.md', latin1.toString('utf8'))

		await folder.applyRow(textRow('notes.md', 'theirs'))

		expect(await readFile(pathOf('.trash/notes.md'))).toEqual(latin1)
	})

	test('a file changed here goes to the trash before another host’s row replaces it', async () => {
		await writeAndSave('a/notes.md', 'v1')
		await write('a/notes.md', 'mine')

		await folder.applyRow(textRow('a/notes.md', 'theirs'))

		expect(await read('a/notes.md')).toBe('theirs')
		expect(await read('.trash/a/notes.md')).toBe('mine')
	})
})

describe('a delete', () => {
	test('moves the file to the trash, and a restore takes it back out', async () => {
		const row = s3Row('uploads/b.png', 'pixels')
		await folder.applyRow(row)

		await folder.applyDelete(row)
		await expect(stat(pathOf('uploads/b.png'))).rejects.toThrow()
		expect(await read('.trash/uploads/b.png')).toBe('pixels')

		await folder.applyRow(row)
		expect(await read('uploads/b.png')).toBe('pixels')
		await expect(stat(pathOf('.trash/uploads/b.png'))).rejects.toThrow()
	})

	test('leaves a file that holds an edit the cloud does not have', async () => {
		await writeAndSave('notes.md', 'v1')
		await write('notes.md', 'v2')

		await folder.applyDelete(textRow('notes.md', 'v1', { is_deleted: true }))

		expect(await read('notes.md')).toBe('v2')
	})

	test('never replaces a different file that is already in the trash', async () => {
		await folder.applyRow(textRow('notes.md', 'v1'))
		await write('.trash/notes.md', 'unsaved')

		await folder.applyDelete(textRow('notes.md', 'v1'))

		expect(await read('.trash/notes.md')).toBe('unsaved')
		expect(await read('.trash/notes (2).md')).toBe('v1')
	})
})

test('a link an agent made in the task folder is never written, moved or trashed through', async () => {
	const outside = join(root, 'outside')
	await mkdir(outside)
	await writeFile(join(outside, 'same.md'), 'theirs')
	await symlink(outside, pathOf('link'))
	await writeAndSave('a.md', 'a')

	await folder.applyRow(textRow('link/new.md', 'new'))
	await folder.applyDelete(textRow('link/same.md', 'theirs', { is_deleted: true }))
	await folder.applyRow(textRow('link/a.md', 'a', { id: 'artifact-a.md', former_names: ['a.md'] }))

	const plainFolder = join(root, 'plain')
	await mkdir(join(plainFolder, 'link'), { recursive: true })
	await writeFile(join(plainFolder, 'link/same.md'), 'mine')
	await moveFolderInto(plainFolder, storagePath())
	await symlink(outside, pathOf('.trash/linked'))
	await expect(moveToTrash(storagePath(), 'linked/a.md', pathOf('a.md'))).rejects.toThrow('is a link')

	expect(await readdir(outside)).toEqual(['same.md'])
	expect(await readFile(join(outside, 'same.md'), 'utf8')).toBe('theirs')
	expect(await read('.trash/link/same.md')).toBe('mine')
	expect(await read('a.md')).toBe('a')
})

test('a copy the server refuses as an old copy of a moved file is not sent again while it is the same', async () => {
	await folder.applyRow(textRow('docs.md', 'the plan', { id: 'artifact-plan', former_names: ['plan.md'] }))
	await write('plan.md', 'the plan')
	await folder.save('plan.md', hashText('the plan'), async () => ({ artifactId: 'artifact-plan', isStaleCopy: true }))

	expect(await folder.findSaved('plan.md', pathOf('plan.md'), () => undefined)).toMatchObject({
		artifactId: 'artifact-plan',
	})
	await write('plan.md', 'changed')
	expect(await folder.findSaved('plan.md', pathOf('plan.md'), () => undefined)).toBeUndefined()
})

describe('two hosts', () => {
	let hosts: Host[] = []

	// A save on one host reaches the other, which writes its record a moment later, next to what the test deletes.
	afterEach(async () => {
		for (const host of hosts.splice(0)) await host.settle()
	})

	async function startTwoHosts() {
		const cloud = new ArtifactCloud()
		cloud.save('plan.md', 'the plan')
		cloud.save('notes.md', 'some notes')
		hosts = [await cloud.addHost(join(root, 'one')), await cloud.addHost(join(root, 'two'))]
		return { cloud, one: hosts[0]!, two: hosts[1]! }
	}

	test('a move on one host renames the file on the other, where nothing is uploaded for it', async () => {
		const { cloud, one, two } = await startTwoHosts()
		await one.agent('mkdir docs && mv plan.md docs/')
		await two.settle()

		expect(await two.files()).toEqual({ 'docs/plan.md': 'the plan', 'notes.md': 'some notes' })
		const files = cloud.files
		expect((await two.scan()).synced).toEqual([])
		expect(cloud.files).toEqual(files)
	})

	test('an edit not uploaded yet survives a move on the other host', async () => {
		const { cloud, one, two } = await startTwoHosts()
		await two.shell('printf edited > plan.md')
		await one.agent('mv plan.md docs.md')
		await two.settle()
		await two.scan()

		expect(cloud.files).toMatchObject({ 'docs.md': 'artifact-1: the plan', 'plan.md': 'artifact-3: edited' })
	})

	test('a delete on one host and an edit on the other keep the edit', async () => {
		const { cloud, one, two } = await startTwoHosts()
		await two.shell('printf edited > plan.md')
		await one.agent('rm plan.md')
		await two.settle()
		await two.scan()
		await one.settle()

		expect(cloud.files).toMatchObject({ 'plan.md': 'artifact-1: edited' })
		expect(await one.files()).toMatchObject({ 'plan.md': 'edited' })
	})
})

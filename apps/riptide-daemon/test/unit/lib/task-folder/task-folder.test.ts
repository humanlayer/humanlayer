import { createHash } from 'node:crypto'
import { chmod, lstat, mkdir, readdir, readFile, rename, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { MAX_ARTIFACT_TEXT_BYTES } from '@humanlayer/session-sdk-artifacts'
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { ArtifactData } from '@/collections/types'
import { hashText, moveFolderInto } from '@/lib/task-folder/files'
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
/** S3 objects by artifact ID. A test can replace `getUrl` to decide when one arrives. */
const bucket = new Map<string, string>()
let getUrl: (row: ArtifactData) => Promise<string>

const storagePath = () => join(root, 'artifacts', 'task')
const recordPath = () => join(root, 'artifact-records', 'task.json')
const pathOf = (name: string) => join(storagePath(), name)
const read = (name: string) => readFile(pathOf(name), 'utf8')

const openTaskFolder = () =>
	new TaskFolder({ storagePath: storagePath(), recordPath: recordPath() }, (row) => getUrl(row))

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

function s3Row(name: string, content: string, change: Partial<ArtifactData> = {}): ArtifactData {
	bucket.set(`artifact-${name}`, content)
	return textRow(name, '', { content_hash: sha256(content), storage_type: 's3', ...change })
}

const save = (name: string, content: string, upload = async () => ({ artifactId: `artifact-${name}` })) =>
	folder.save(name, hashText(content), upload)

/** Writes a file and saves it, as an agent's Write tool and its hook do. */
async function writeAndSave(name: string, content: string): Promise<void> {
	await write(name, content)
	await save(name, content)
}

const urlOf = (content: string) => `data:application/octet-stream,${encodeURIComponent(content)}`

const refused = async () => Promise.reject(new Error('refused'))

beforeEach(async () => {
	root = await createUniqueTempDir('task-folder-test')
	await mkdir(storagePath(), { recursive: true })
	bucket.clear()
	getUrl = async (row) => urlOf(bucket.get(row.id) ?? '')
	folder = openTaskFolder()
})

afterEach(async () => {
	await folder.flush()
	await rm(root, { recursive: true, force: true })
})

describe('a failed upload', () => {
	test('leaves a new file alone, rejects, and leaves something to upload', async () => {
		await write('notes.md', 'new')

		await expect(save('notes.md', 'new', refused)).rejects.toThrow('refused')

		expect(await read('notes.md')).toBe('new')
		expect(await folder.findSaved('notes.md', pathOf('notes.md'), () => undefined)).toBeUndefined()
	})

	test('leaves an edit alone when the old row arrives again', async () => {
		await writeAndSave('notes.md', 'v1')
		await write('notes.md', 'v2')
		await expect(save('notes.md', 'v2', refused)).rejects.toThrow()

		await folder.applyRow(textRow('notes.md', 'v1'))

		expect(await read('notes.md')).toBe('v2')
	})

	test('does not stop the next save', async () => {
		await write('notes.md', 'v1')
		const [first, second] = await Promise.allSettled([save('notes.md', 'v1', refused), save('notes.md', 'v1')])

		expect([first.status, second.status]).toEqual(['rejected', 'fulfilled'])
	})

	test('after the row was saved keeps the file uploadable, even when its row arrives', async () => {
		const content = 'pixels'
		await write('shot.png', content)
		const bytesRefused = folder.save('shot.png', sha256(content), async (rowSaved) => {
			await rowSaved('artifact-shot.png')
			throw new Error('HTTP 403')
		})
		await expect(bytesRefused).rejects.toThrow('HTTP 403')
		const row = s3Row('shot.png', content)
		await folder.applyRow(row)
		await restart()

		expect(await read('shot.png')).toBe(content)
		expect(await folder.findSaved('shot.png', pathOf('shot.png'), () => row)).toBeUndefined()
	})

	test('whose answer was lost keeps the file uploadable when the row that the server saved arrives', async () => {
		const content = 'pixels'
		await write('shot.png', content)
		const lostAnswer = folder.save('shot.png', sha256(content), async () => {
			throw new DOMException('The operation timed out.', 'TimeoutError')
		})
		await expect(lostAnswer).rejects.toThrow('timed out')
		const row = s3Row('shot.png', content)
		expect(await folder.findSaved('shot.png', pathOf('shot.png'), () => row)).toBeUndefined()
		await folder.applyRow(row)
		await folder.flush()
		folder = openTaskFolder() // the mark is in the record now

		expect(await read('shot.png')).toBe(content)
		expect(await folder.findSaved('shot.png', pathOf('shot.png'), () => row)).toBeUndefined()

		await folder.save('shot.png', sha256(content), async (rowSaved) => {
			await rowSaved(row.id)
			return { artifactId: row.id }
		})
		expect(await folder.findSaved('shot.png', pathOf('shot.png'), () => row)).toMatchObject({ artifactId: row.id })
	})

	test('keeps the file uploadable in a folder that replaced the task folder', async () => {
		await write('shot.png', 'pixels')
		const bytesRefused = folder.save('shot.png', sha256('pixels'), async (rowSaved) => {
			await rowSaved('artifact-shot.png')
			throw new Error('HTTP 403')
		})
		await expect(bytesRefused).rejects.toThrow('HTTP 403')
		await rename(storagePath(), join(root, 'old-folder'))
		await write('shot.png', 'pixels')
		const row = s3Row('shot.png', 'pixels')

		const listNames = async () => ({ names: new Set<string>(), unreadable: [] })
		expect(await folder.compare({ listNames, listRows: () => [row] })).toBeUndefined()
		expect(await folder.findSaved('shot.png', pathOf('shot.png'), () => row)).toBeUndefined()
	})
})

describe('echoes of this host’s saves', () => {
	test('a late echo of the first of two quick saves changes nothing', async () => {
		await writeAndSave('notes.md', 'v1')
		await writeAndSave('notes.md', 'v2')

		await folder.applyRow(textRow('notes.md', 'v1'))
		expect(await read('notes.md')).toBe('v2')

		await folder.applyRow(textRow('notes.md', 'v2'))
		expect(await read('notes.md')).toBe('v2')
	})

	test('a row waits for a save of the same file that is under way', async () => {
		await writeAndSave('notes.md', 'v1')
		await write('notes.md', 'v2')
		let finish = () => {}
		const uploading = new Promise<void>((resolve) => (finish = resolve))
		const saving = save('notes.md', 'v2', async () => {
			await uploading
			return { artifactId: 'artifact-notes.md' }
		})
		const echo = folder.applyRow(textRow('notes.md', 'v1'))
		finish()
		await Promise.all([saving, echo])

		expect(await read('notes.md')).toBe('v2')
	})

	test('another host can put back content that this host saved earlier', async () => {
		await writeAndSave('notes.md', 'v1')
		await writeAndSave('notes.md', 'v2')
		await folder.applyRow(textRow('notes.md', 'v1'))
		await folder.applyRow(textRow('notes.md', 'v2'))

		await folder.applyRow(textRow('notes.md', 'v1'))

		expect(await read('notes.md')).toBe('v1')
	})
})

describe('a row from another host', () => {
	test('replaces a file this host has not changed', async () => {
		await writeAndSave('notes.md', 'v1')
		await folder.applyRow(textRow('notes.md', 'theirs'))
		expect(await read('notes.md')).toBe('theirs')
	})

	test('puts a file that changed here in the trash before it is replaced', async () => {
		await writeAndSave('a/notes.md', 'v1')
		await write('a/notes.md', 'mine')

		await folder.applyRow(textRow('a/notes.md', 'theirs'))

		expect(await read('a/notes.md')).toBe('theirs')
		expect(await read('.trash/a/notes.md')).toBe('mine')
		expect(folder.takeTrashed()).toEqual([{ path: 'a/notes.md', trashed: '.trash/a/notes.md', isDeleted: false }])
		expect(folder.takeTrashed()).toEqual([])
	})

	test('does not count as a local change, so an agent that reads the old file uploads nothing', async () => {
		await writeAndSave('notes.md', 'v1')

		const saved = await folder.findSaved('notes.md', pathOf('notes.md'), () => textRow('notes.md', 'theirs'))

		expect(saved).toMatchObject({ hash: hashText('v1') })
	})

	test('keeps the mode of a script', async () => {
		await writeAndSave('run.sh', 'v1')
		const { chmod } = await import('node:fs/promises')
		await chmod(pathOf('run.sh'), 0o755)

		await folder.applyRow(textRow('run.sh', 'v2'))

		expect((await stat(pathOf('run.sh'))).mode & 0o777).toBe(0o755)
	})

	test('is dropped when its download ends after a newer save', async () => {
		let arrive = (_url: string) => {}
		let started = () => {}
		const downloading = new Promise<void>((resolve) => (started = resolve))
		getUrl = () => {
			started()
			return new Promise((resolve) => (arrive = resolve))
		}
		const row = folder.applyRow(s3Row('shot.png', 'theirs'))
		await downloading
		await write('shot.png', 'mine')
		await folder.save('shot.png', sha256('mine'), async () => ({ artifactId: 'artifact-shot.png' }))
		arrive(urlOf('theirs'))
		await row

		expect(await read('shot.png')).toBe('mine')
	})

	test('leaves no temporary files behind', async () => {
		await folder.applyRow(textRow('notes.md', 'v1'))
		expect(await readdir(join(root, 'artifacts', '.incoming'))).toEqual([])
		expect(await readdir(storagePath())).toEqual(['notes.md'])
	})
})

describe('a restart', () => {
	test('keeps an edit that never uploaded, and it is still there to upload', async () => {
		await writeAndSave('notes.md', 'v1')
		await write('notes.md', 'v2')
		await expect(save('notes.md', 'v2', refused)).rejects.toThrow()
		await restart()

		const row = textRow('notes.md', 'v1')
		await folder.applyRow(row)

		expect(await read('notes.md')).toBe('v2')
		expect(await folder.findSaved('notes.md', pathOf('notes.md'), () => row)).toBeUndefined()
	})

	test('keeps a local file in the trash when the record cannot be read', async () => {
		await writeAndSave('notes.md', 'mine')
		await folder.flush()
		await writeFile(recordPath(), '{ not json')
		folder = openTaskFolder()

		await folder.applyRow(textRow('notes.md', 'theirs'))

		expect(await read('notes.md')).toBe('theirs')
		expect(await read('.trash/notes.md')).toBe('mine')
	})
})

describe('a delete', () => {
	test('is done, with its record, before a flush resolves', async () => {
		const row = textRow('notes.md', 'v1')
		await folder.applyRow(row)
		await folder.flush()

		const deleting = folder.applyDelete({ ...row, is_deleted: true })
		await folder.flush()

		expect(await read('.trash/notes.md')).toBe('v1')
		expect(JSON.parse(await readFile(recordPath(), 'utf8'))).toEqual({})
		await deleting
	})

	test('moves a nested file to the trash with its folders', async () => {
		const row = s3Row('uploads/b.png', 'pixels')
		await folder.applyRow(row)

		await folder.applyDelete(row)

		await expect(stat(pathOf('uploads/b.png'))).rejects.toThrow()
		expect(await read('.trash/uploads/b.png')).toBe('pixels')
		expect(folder.takeTrashed()).toEqual([]) // the cloud's trash has the same file
	})

	test('removes the folders it leaves empty, and no others', async () => {
		const rows = [s3Row('screens/old/a.png', 'a'), s3Row('screens/b.png', 'b')]
		for (const row of rows) await folder.applyRow(row)
		await mkdir(pathOf('screens/empty'))

		await folder.applyDelete(rows[0]!)
		expect((await readdir(pathOf('screens'))).sort()).toEqual(['b.png', 'empty'])

		await folder.applyDelete(rows[1]!)
		expect(await readdir(pathOf('screens'))).toEqual(['empty'])
		expect(await readdir(storagePath())).toContain('.trash')
	})

	test('of a file that differs, on the first run without a record, says where that file is now', async () => {
		await write('notes.md', 'mine')

		await folder.applyDelete(textRow('notes.md', 'theirs', { is_deleted: true }))

		expect(await read('.trash/notes.md')).toBe('mine')
		expect(folder.takeTrashed()).toEqual([{ path: 'notes.md', trashed: '.trash/notes.md', isDeleted: true }])
	})

	test('of a file whose bytes never reached the cloud says where that file is now', async () => {
		await write('shot.png', 'pixels')
		const upload = folder.save('shot.png', sha256('pixels'), async (rowSaved) => {
			await rowSaved('artifact-shot.png')
			throw new Error('HTTP 403')
		})
		await expect(upload).rejects.toThrow('HTTP 403')

		await folder.applyDelete(s3Row('shot.png', 'pixels', { is_deleted: true }))

		expect(await read('.trash/shot.png')).toBe('pixels')
		expect(folder.takeTrashed()).toEqual([{ path: 'shot.png', trashed: '.trash/shot.png', isDeleted: true }])
	})

	test('leaves a file that holds an edit the cloud does not have', async () => {
		await writeAndSave('notes.md', 'v1')
		await write('notes.md', 'v2')

		await folder.applyDelete(textRow('notes.md', 'v1', { is_deleted: true }))

		expect(await read('notes.md')).toBe('v2')
		expect(folder.takeTrashed()).toEqual([{ path: 'notes.md', isDeleted: true }])
	})

	test('never replaces a different file that is already in the trash', async () => {
		for (const content of ['first', 'second', 'second']) {
			await folder.applyRow(textRow('notes.md', content))
			await write('.trash/notes.md', 'unsaved')
			await folder.applyDelete(textRow('notes.md', content))
		}

		expect(await read('.trash/notes.md')).toBe('unsaved')
		expect(await read('.trash/notes (2).md')).toBe('first')
		expect(await read('.trash/notes (3).md')).toBe('second')
		expect(await readdir(pathOf('.trash'))).toHaveLength(3)
	})
})

describe('a link that an agent made in the task folder', () => {
	const outside = () => join(root, 'outside')

	/** Every file and folder in the linked folder outside the task folder, with what the files hold. */
	async function outsideNow(): Promise<Record<string, string>> {
		const entries = await readdir(outside(), { recursive: true, withFileTypes: true })
		const found = await Promise.all(
			entries.map(async (entry) => {
				const path = join(entry.parentPath, entry.name)
				return [path.slice(outside().length + 1), entry.isFile() ? await readFile(path, 'utf8') : 'folder']
			}),
		)
		return Object.fromEntries(found)
	}

	beforeEach(async () => {
		await mkdir(join(outside(), 'sub'), { recursive: true })
		await writeFile(join(outside(), 'same.md'), 'theirs')
		await writeFile(join(outside(), 'other.md'), 'outside')
		await writeFile(join(outside(), 'sub/only.md'), 'only')
	})

	test('is never written, moved, trashed or removed through', async () => {
		await symlink(outside(), pathOf('link'))
		const before = await outsideNow()
		await writeAndSave('a.md', 'a')

		await folder.applyRow(textRow('link/new.md', 'new'))
		await folder.applyRow(textRow('link/other.md', 'theirs'))
		await folder.applyRow(textRow('link/same.md', 'theirs'))
		await folder.applyDelete(textRow('link/same.md', 'theirs', { is_deleted: true }))
		await folder.applyDelete(textRow('link/sub/only.md', 'only', { is_deleted: true }))
		await folder.applyRow(textRow('link/a.md', 'a', { id: 'artifact-a.md', former_names: ['a.md'] }))

		expect(await outsideNow()).toEqual(before)
		expect(await read('a.md')).toBe('a')
		expect(await readdir(storagePath())).toEqual(['a.md', 'link'])
	})

	test('as the trash, never gets a file', async () => {
		await symlink(outside(), pathOf('.trash'))
		const before = await outsideNow()
		await writeAndSave('notes.md', 'v1')
		await write('notes.md', 'mine')
		await writeAndSave('old.md', 'old')

		await folder.applyRow(textRow('notes.md', 'theirs'))
		await folder.applyDelete(textRow('old.md', 'old', { is_deleted: true }))

		expect(await outsideNow()).toEqual(before)
		expect(await read('notes.md')).toBe('mine')
		expect(await read('old.md')).toBe('old')
	})

	test('in place of a folder that held a file, does not take a move or delete of that file', async () => {
		await writeAndSave('docs/moved.md', 'moved')
		await writeAndSave('docs/deleted.md', 'deleted')
		await rm(pathOf('docs'), { recursive: true })
		await writeFile(join(outside(), 'moved.md'), 'moved')
		await writeFile(join(outside(), 'deleted.md'), 'deleted')
		await symlink(outside(), pathOf('docs'))
		const before = await outsideNow()

		await folder.applyRow(
			textRow('moved.md', 'moved', { id: 'artifact-docs/moved.md', former_names: ['docs/moved.md'] }),
		)
		await folder.applyDelete(textRow('docs/deleted.md', 'deleted', { is_deleted: true }))

		expect(await outsideNow()).toEqual(before)
	})
})

describe('a restore', () => {
	test('removes the trash copy that the cloud has', async () => {
		await folder.applyRow(textRow('notes.md', 'v1'))
		await folder.applyDelete(textRow('notes.md', 'v1'))

		await folder.applyRow(textRow('notes.md', 'v1'))

		expect(await read('notes.md')).toBe('v1')
		await expect(stat(pathOf('.trash/notes.md'))).rejects.toThrow()
	})

	test('keeps a trash copy with content the cloud does not have', async () => {
		await write('.trash/notes.md', 'unsaved')

		await folder.applyRow(textRow('notes.md', 'v1'))

		expect(await read('notes.md')).toBe('v1')
		expect(await read('.trash/notes.md')).toBe('unsaved')
	})
})

describe('finding a file’s saved copy', () => {
	test('works for a file with the row’s content that this host never recorded', async () => {
		await write('notes.md', 'v1')
		const row = textRow('notes.md', 'v1')
		expect(await folder.findSaved('notes.md', pathOf('notes.md'), () => row)).toEqual({
			artifactId: row.id,
			hash: row.content_hash,
		})
	})

	test('looks past a changed modification time', async () => {
		await writeAndSave('notes.md', 'v1')
		await utimes(pathOf('notes.md'), new Date(0), new Date(0))
		expect(await folder.findSaved('notes.md', pathOf('notes.md'), () => undefined)).toBeDefined()
	})

	test.each([
		['cp -p', 'printf "the PLAN" > ../other.md && touch -r plan.md ../other.md && cp -p ../other.md plan.md'],
		['touch -r', 'cp -p plan.md ../before && printf "the PLAN" > plan.md && touch -r ../before plan.md'],
	])('notices an edit in place that keeps the size and time, as with %s', async (_, command) => {
		const cloud = new ArtifactCloud()
		cloud.save('plan.md', 'the plan')
		const host = await cloud.addHost(join(root, 'host'))
		const before = await stat(join(host.path, 'plan.md'), { bigint: true })
		await host.shell(command)
		const after = await stat(join(host.path, 'plan.md'), { bigint: true })
		expect([after.ino, after.size, after.mtimeNs]).toEqual([before.ino, before.size, before.mtimeNs])

		await host.agent('ls')
		expect(cloud.files).toEqual({ 'plan.md': 'artifact-1: the PLAN' })
	})

	test('finds nothing for a deleted artifact, so a new file with its name uploads', async () => {
		await write('notes.md', 'v1')
		const row = textRow('notes.md', 'v1', { is_deleted: true })
		expect(await folder.findSaved('notes.md', pathOf('notes.md'), () => row)).toBeUndefined()
	})

	test('finds nothing for a .json file stored in S3, so that it becomes text', async () => {
		const row = s3Row('data.json', '{}')
		await folder.applyRow(row)
		expect(await folder.findSaved('data.json', pathOf('data.json'), () => row)).toBeUndefined()
	})

	test('finds a .json file that is too large to become text', async () => {
		const row = s3Row('data.json', ' '.repeat(MAX_ARTIFACT_TEXT_BYTES + 1))
		await write('data.json', bucket.get(row.id) ?? '')
		expect(await folder.findSaved('data.json', pathOf('data.json'), () => row)).toMatchObject({
			artifactId: row.id,
		})
	})
})

test('scans run one at a time, also after one that failed', async () => {
	const events: string[] = []
	const scan = (name: string) =>
		folder.scan(async () => {
			events.push(`${name} starts`)
			await Promise.resolve()
			events.push(`${name} ends`)
			if (name === 'first') throw new Error('failed')
		})

	const results = await Promise.allSettled([scan('first'), scan('second')])

	expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled'])
	expect(events).toEqual(['first starts', 'first ends', 'second starts', 'second ends'])
})

describe('moving a plain folder into the task folder', () => {
	test('keeps both versions of a file that is in both', async () => {
		const plain = join(root, 'plain')
		await mkdir(join(plain, 'a'), { recursive: true })
		await writeFile(join(plain, 'a', 'notes.md'), 'from the repository')
		await writeFile(join(plain, 'same.md'), 'same')
		await write('a/notes.md', 'from the task folder')
		await write('a/other.md', 'other')
		await write('same.md', 'same')

		await moveFolderInto(plain, storagePath())

		expect(await read('a/notes.md')).toBe('from the repository')
		expect(await read('.trash/a/notes.md')).toBe('from the task folder')
		expect(await read('a/other.md')).toBe('other')
		expect(await readdir(pathOf('.trash'))).toEqual(['a'])
	})

	test('moves a link as it is, and nothing from where it leads', async () => {
		const plain = join(root, 'plain')
		const elsewhere = join(root, 'elsewhere')
		await mkdir(plain)
		await mkdir(elsewhere)
		await writeFile(join(elsewhere, 'important.md'), 'not the task’s')
		await write('linked/important.md', 'the task’s')
		await symlink(elsewhere, join(plain, 'linked'))
		await writeFile(join(plain, 'a.md'), 'a')

		await moveFolderInto(plain, storagePath())

		expect(await readdir(elsewhere)).toEqual(['important.md'])
		expect(await readFile(join(elsewhere, 'important.md'), 'utf8')).toBe('not the task’s')
		expect(await read('linked/important.md')).toBe('the task’s')
		expect(await read('a.md')).toBe('a')
		await expect(stat(pathOf('.trash'))).rejects.toThrow()
	})

	test('moves a link to a folder where its name is free', async () => {
		const plain = join(root, 'plain')
		const elsewhere = join(root, 'elsewhere')
		await mkdir(plain)
		await mkdir(elsewhere)
		await writeFile(join(elsewhere, 'important.md'), 'kept')
		await symlink(elsewhere, join(plain, 'linked'))

		await moveFolderInto(plain, storagePath())

		expect((await lstat(pathOf('linked'))).isSymbolicLink()).toBe(true)
		expect(await readdir(elsewhere)).toEqual(['important.md'])
	})
})

describe('looking for files that vanished', () => {
	const compare = (rows: ArtifactData[]) =>
		folder.compare({ listNames: async () => ({ names: new Set<string>(), unreadable: [] }), listRows: () => rows })
	const noDownloads = () => Promise.reject(Object.assign(new Error('gone'), { status: 404 }))

	test('a file that never downloaded did not vanish', async () => {
		getUrl = noDownloads
		const row = s3Row('shot.png', 'pixels')
		await folder.applyRow(row).catch(() => undefined)
		expect(await folder.missing(0)).toEqual(['shot.png'])

		expect((await compare([row]))?.diff).toEqual({ moves: [], deletes: [], uploads: [] })
	})

	test('a file that was moved in the cloud before it downloaded is missing only under its new name', async () => {
		getUrl = noDownloads
		const row = s3Row('shot.png', 'pixels')
		await folder.applyRow(row).catch(() => undefined)
		const moved = { ...row, file_name: 'screenshots/shot.png', former_names: ['shot.png'] }
		await folder.applyRow(moved).catch(() => undefined)
		expect(await folder.missing(0)).toEqual(['screenshots/shot.png'])
	})

	test('a file whose newer version never downloaded is not deleted in the cloud', async () => {
		await folder.applyRow(s3Row('shot.png', 'old pixels'))
		getUrl = noDownloads
		const row = s3Row('shot.png', 'new pixels')
		await folder.applyRow(row).catch(() => undefined)
		await rm(pathOf('shot.png'))

		const found = await compare([row])
		if (!found) throw new Error('The folder is there')
		const send = vi.fn(async () => ({ moved: [], deleted: [] }))
		const context = { listNames: async () => ({ names: new Set<string>(), unreadable: [] }), listRows: () => [row] }
		await folder.applyChanges(found, { ...context, failedUploads: new Set(), lookAgain: async () => {}, send })
		expect(send).not.toHaveBeenCalled()
	})

	test('a file deleted while its newer version downloads comes back in that version', async () => {
		await folder.applyRow(s3Row('shot.png', 'old pixels'))
		let arrive = (_url: string) => {}
		let started = () => {}
		const downloading = new Promise<void>((resolve) => (started = resolve))
		getUrl = () => {
			started()
			return new Promise((resolve) => (arrive = resolve))
		}
		const row = s3Row('shot.png', 'new pixels')
		const arrival = folder.applyRow(row)
		await downloading
		await rm(pathOf('shot.png'))

		const found = await compare([row])
		if (!found) throw new Error('The folder is there')
		const send = vi.fn(async () => ({ moved: [], deleted: [] }))
		const context = { listNames: async () => ({ names: new Set<string>(), unreadable: [] }), listRows: () => [row] }
		await folder.applyChanges(found, { ...context, failedUploads: new Set(), lookAgain: async () => {}, send })
		arrive(urlOf('new pixels'))
		await arrival

		expect(send).not.toHaveBeenCalled()
		expect(await read('shot.png')).toBe('new pixels')
		expect(await folder.missing(0)).toEqual([])
	})

	test('a file whose bytes never reached the cloud is not deleted there', async () => {
		await write('shot.png', 'pixels')
		const upload = folder.save('shot.png', sha256('pixels'), async (rowSaved) => {
			await rowSaved('artifact-shot.png')
			throw new Error('HTTP 403')
		})
		await expect(upload).rejects.toThrow()
		await rm(pathOf('shot.png'))
		expect((await compare([s3Row('shot.png', 'pixels')]))?.diff.deletes).toEqual([])
	})

	test('a move without an answer keeps the mark that the file’s bytes never reached the cloud', async () => {
		await write('shot.png', 'pixels')
		const bytesRefused = folder.save('shot.png', sha256('pixels'), async (rowSaved) => {
			await rowSaved('artifact-shot.png')
			throw new Error('HTTP 403')
		})
		await expect(bytesRefused).rejects.toThrow('HTTP 403')
		await mkdir(pathOf('screens'))
		await rename(pathOf('shot.png'), pathOf('screens/shot.png'))
		const row = s3Row('shot.png', 'pixels')

		const found = await compare([row])
		if (!found) throw new Error('The folder is there')
		expect(found.diff.moves).toMatchObject([{ from: 'shot.png', to: 'screens/shot.png' }])
		const send = vi.fn(async () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')))
		const context = { listNames: async () => ({ names: new Set<string>(), unreadable: [] }), listRows: () => [row] }
		await expect(
			folder.applyChanges(found, { ...context, failedUploads: new Set(), lookAgain: async () => {}, send }),
		).rejects.toThrow('timed out')
		// The server moved it after all.
		const moved = { ...row, file_name: 'screens/shot.png', former_names: ['shot.png'] }
		await folder.applyRow(moved)

		expect(await read('screens/shot.png')).toBe('pixels')
		expect(await folder.findSaved('screens/shot.png', pathOf('screens/shot.png'), () => moved)).toBeUndefined()
	})

	test('a file that a row wrote and that is gone by the next look is deleted while a folder cannot be read', async () => {
		await writeAndSave('docs/a.md', 'a')
		await chmod(pathOf('docs'), 0o000)
		try {
			await compare([])
			const row = textRow('b.md', 'b')
			await folder.applyRow(row)
			await rm(pathOf('b.md'))

			const found = await compare([row])
			if (!found) throw new Error('The folder is there')
			const send = vi.fn(async () => ({ moved: [], deleted: [{ artifactId: row.id, path: 'b.md' }] }))
			const context = {
				listNames: async () => ({ names: new Set<string>(), unreadable: [] }),
				listRows: () => [row],
			}
			const applied = await folder.applyChanges(found, {
				...context,
				failedUploads: new Set(),
				lookAgain: async () => {},
				send,
			})
			expect(applied.deleted).toEqual(['b.md'])
		} finally {
			await chmod(pathOf('docs'), 0o755)
		}
	})

	test.each([
		['listed', 0o000],
		['looked into', 0o400],
	])('files in a folder that cannot be %s are not gone', async (_, mode) => {
		await writeAndSave('docs/a.md', 'a')
		await writeAndSave('b.md', 'b')
		await rm(pathOf('b.md'))
		await chmod(pathOf('docs'), mode)
		const found = await compare([]).finally(() => chmod(pathOf('docs'), 0o755))
		expect(found?.unreadable).toEqual(['docs'])
		expect([...(found?.vanished.keys() ?? [])]).toEqual(['b.md'])
	})
})

describe('a copy that the server refuses as an old copy of a moved file', () => {
	const compare = (rows: ArtifactData[]) =>
		folder.compare({ listNames: async () => ({ names: new Set<string>(), unreadable: [] }), listRows: () => rows })

	test('is not that artifact here, and is not sent again while it is the same', async () => {
		const moved = textRow('docs.md', 'the plan', { id: 'artifact-plan', former_names: ['plan.md'] })
		await folder.applyRow(moved)
		await write('plan.md', 'the plan')
		const upload = vi.fn(async () => ({ artifactId: 'artifact-plan', isStaleCopy: true }))
		await folder.save('plan.md', hashText('the plan'), upload)
		expect(await folder.findSaved('plan.md', pathOf('plan.md'), () => undefined)).toMatchObject({
			artifactId: 'artifact-plan',
		})

		// An edit in the cloud leaves the copy alone.
		const edited = { ...moved, content: 'edited', content_hash: hashText('edited') }
		await folder.applyRow(edited)
		expect([await read('plan.md'), await read('docs.md')]).toEqual(['the plan', 'edited'])
		expect(folder.takeTrashed()).toEqual([])

		// Removing the artifact's file is a delete, not a move back to the copy.
		await rm(pathOf('docs.md'))
		const found = await compare([edited])
		expect(found?.diff).toMatchObject({ moves: [], deletes: [{ artifactId: 'artifact-plan', path: 'docs.md' }] })

		await write('plan.md', 'changed')
		expect(await folder.findSaved('plan.md', pathOf('plan.md'), () => undefined)).toBeUndefined()
	})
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
		const one = await cloud.addHost(join(root, 'one'))
		const two = await cloud.addHost(join(root, 'two'))
		hosts = [one, two]
		return { cloud, one, two }
	}

	test('a move on one host renames the file on the other, where nothing is uploaded for it', async () => {
		const { cloud, one, two } = await startTwoHosts()
		const before = await stat(join(two.path, 'plan.md'))
		await one.agent('mkdir docs && mv plan.md docs/')
		await two.settle()

		expect(await two.files()).toEqual({ 'docs/plan.md': 'the plan', 'notes.md': 'some notes' })
		expect((await stat(join(two.path, 'docs/plan.md'))).ino).toBe(before.ino)
		const files = cloud.files
		expect((await two.scan()).synced).toEqual([])
		expect(cloud.files).toEqual(files)
	})

	test('a move out of a folder on one host leaves no empty folder on the other', async () => {
		const { one, two } = await startTwoHosts()
		await one.agent('mkdir docs && mv plan.md docs/')
		await two.settle()
		await one.agent('mv docs/plan.md plan.md && rmdir docs')
		await two.settle()

		expect(await two.files()).toEqual({ 'plan.md': 'the plan', 'notes.md': 'some notes' })
		expect(await readdir(two.path)).not.toContain('docs')
	})

	test('an edit that was not uploaded yet survives a move on the other host', async () => {
		const { cloud, one, two } = await startTwoHosts()
		await two.shell('printf edited > plan.md')
		await one.agent('mv plan.md docs.md')
		await two.settle()
		expect(await two.files()).toMatchObject({ 'plan.md': 'edited', 'docs.md': 'the plan' })

		await two.scan()
		expect(cloud.files).toMatchObject({ 'docs.md': 'artifact-1: the plan', 'plan.md': 'artifact-3: edited' })
	})

	test('a file that is in the way of a moved one goes to the trash', async () => {
		const { one, two } = await startTwoHosts()
		await two.shell('printf mine > docs.md')
		await one.agent('mv plan.md docs.md')
		await two.settle()
		expect(await two.files()).toEqual({ 'docs.md': 'the plan', 'notes.md': 'some notes' })
		expect(await readFile(join(two.path, '.trash', 'docs.md'), 'utf8')).toBe('mine')
	})

	test('a swap and a new case arrive as they are', async () => {
		const { one, two } = await startTwoHosts()
		await one.agent('mv plan.md tmp && mv notes.md plan.md && mv tmp notes.md')
		await two.settle()
		expect(await two.files()).toEqual({ 'plan.md': 'some notes', 'notes.md': 'the plan' })
		await one.agent('mv plan.md Plan.md')
		await two.settle()
		expect(await two.files()).toEqual({ 'Plan.md': 'some notes', 'notes.md': 'the plan' })
	})

	test('a host that was away catches up with moves, deletes and a new file at an old path', async () => {
		const { cloud, one, two } = await startTwoHosts()
		two.isOffline = true
		await one.agent('mv plan.md a.md')
		await one.agent('mv a.md b.md && printf new > plan.md')
		await one.agent('mv notes.md c.md')
		await one.agent('rm c.md')
		await two.catchUp()
		expect(await two.files()).toEqual({ 'b.md': 'the plan', 'plan.md': 'new' })
		const files = cloud.files
		await two.scan()
		expect(cloud.files).toEqual(files)
	})

	test('a host that did not hear about a move does not bring the old file back', async () => {
		const { cloud, one, two } = await startTwoHosts()
		two.isOffline = true
		await one.agent('mv plan.md docs.md')
		await two.restart() // it forgets nothing, but looks at every file again
		await two.agent('touch -t 203001010000 plan.md')
		await two.catchUp()
		await two.scan()
		expect(cloud.files).toEqual({ 'docs.md': 'artifact-1: the plan', 'notes.md': 'artifact-2: some notes' })
		expect(await two.files()).toEqual({ 'docs.md': 'the plan', 'notes.md': 'some notes' })
	})

	test.each([
		[
			'one command',
			['mv plan.md docs.md && cp docs.md plan.md'],
			{ 'plan.md': 'artifact-1', 'docs.md': 'artifact-3' },
		],
		[
			'two commands',
			['mv plan.md docs.md', 'cp docs.md plan.md'],
			{ 'docs.md': 'artifact-1', 'plan.md': 'artifact-3' },
		],
	])(
		'a copy at the old path of a file that one host moves, in %s, is a new file on both',
		async (_, commands, ids) => {
			const { cloud, one, two } = await startTwoHosts()
			for (const command of commands) await one.agent(command)
			await two.settle()

			expect(cloud.files).toEqual({
				'docs.md': `${ids['docs.md']}: the plan`,
				'notes.md': 'artifact-2: some notes',
				'plan.md': `${ids['plan.md']}: the plan`,
			})
			const files = { 'docs.md': 'the plan', 'notes.md': 'some notes', 'plan.md': 'the plan' }
			expect(await two.files()).toEqual(files)
			expect(await one.files()).toEqual(files)
		},
	)

	test('a copy at the old path on a host that followed the move is a new file on both', async () => {
		const { cloud, one, two } = await startTwoHosts()
		await one.agent('mv plan.md docs.md')
		await two.settle()
		const { failed } = await two.agent('cp docs.md plan.md')
		await one.settle()

		expect(failed).toEqual([])
		expect(cloud.files).toMatchObject({ 'docs.md': 'artifact-1: the plan', 'plan.md': 'artifact-3: the plan' })
		expect(await one.files()).toEqual({ 'docs.md': 'the plan', 'notes.md': 'some notes', 'plan.md': 'the plan' })
	})

	test('a host that did not hear about a move cannot save an earlier version at the old path', async () => {
		const { cloud, one, two } = await startTwoHosts()
		await one.agent('printf edited > plan.md')
		await two.settle()
		two.isOffline = true
		await one.agent('mv plan.md docs.md')
		const { synced, failed } = await two.agent("printf 'the plan' > plan.md")

		expect(synced).toEqual([])
		expect(failed).toMatchObject([{ fileName: 'plan.md', willRetry: false }])
		expect(cloud.files).toEqual({ 'docs.md': 'artifact-1: edited', 'notes.md': 'artifact-2: some notes' })
		await two.catchUp()
		expect(await two.files()).toMatchObject({ 'docs.md': 'edited' })
	})

	test('when both move the same file, the first one counts and nothing is lost', async () => {
		const { cloud, one, two } = await startTwoHosts()
		two.isOffline = true
		await one.agent('mv plan.md one.md')
		await two.agent('mv plan.md two.md')
		await two.catchUp()
		expect(cloud.files).toMatchObject({ 'one.md': 'artifact-1: the plan', 'two.md': 'artifact-3: the plan' })
		expect(await two.files()).toMatchObject({ 'one.md': 'the plan', 'two.md': 'the plan' })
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

	test('a late row from before a move does not move the file back', async () => {
		const { cloud, one } = await startTwoHosts()
		one.isOffline = true
		await one.agent('printf edited > plan.md')
		await one.agent('mv plan.md docs.md')
		await one.catchUp()
		expect(await one.files()).toEqual({ 'docs.md': 'edited', 'notes.md': 'some notes' })
		expect(cloud.files).toMatchObject({ 'docs.md': 'artifact-1: edited' })
	})
})

// shared-folders.test.ts has the rarer cases.
describe('a folder that another task shares', () => {
	const originals = { 'design/colors.txt': 'blue', 'design/icons/close.md': '<svg/>', 'plan.md': 'the plan' }
	const startHost = async () => {
		const [source, cloud] = [new ArtifactCloud(), new ArtifactCloud()]
		source.save('tokens/colors.txt', 'blue')
		source.save('tokens/icons/close.md', '<svg/>')
		source.save('notes.md', 'not shared')
		cloud.save('plan.md', 'the plan')
		const host = await cloud.addHost(join(root, 'host'))
		await cloud.share('design', source, 'tokens')
		return { source, cloud, host }
	}

	test('arrives read-only and follows its source', async () => {
		const { source, host } = await startHost()
		const modeOf = async (name: string) => (await stat(join(host.path, name))).mode & 0o777
		expect(await host.files()).toEqual(originals)
		expect(await modeOf('design/colors.txt')).toBe(0o444)

		source.save('tokens/colors.txt', 'red')
		source.save('tokens/new.txt', 'new')
		source.move('tokens/icons/close.md', 'icons/close.md')
		await host.settle()
		expect(await host.files()).toEqual({
			'design/colors.txt': 'red',
			'design/new.txt': 'new',
			'plan.md': 'the plan',
		})
		expect(await modeOf('design/colors.txt')).toBe(0o444)
		expect(await host.exists('design/icons')).toBe(false)
	})

	test.each([
		['a write', 'chmod +w design/colors.txt && printf green > design/colors.txt', 'green'],
		['a replaced file', 'printf green > new.txt && mv -f new.txt design/colors.txt', 'green'],
		['an rm', 'rm -f design/colors.txt', undefined],
	])('%s is undone, and the agent hears where the source is', async (_, command, agentsVersion) => {
		const { source, cloud, host } = await startHost()
		const before = [source.files, cloud.files]
		const { synced, failed, changes, sharedNotes } = await host.agent(command)

		expect(await host.files()).toEqual(originals)
		const trashed = await readFile(join(host.path, '.trash/design/colors.txt'), 'utf8').catch(() => undefined)
		expect(trashed).toBe(agentsVersion)
		expect(sharedNotes).toHaveLength(1)
		expect(sharedNotes[0]).toContain('- design/colors.txt')
		expect(sharedNotes[0]).toContain(
			`design/ comes from tokens/ in the task "Design system" (${source.taskId}). Change its files there.`,
		)
		expect([synced, failed, changes]).toEqual([[], [], { moved: [], deleted: [] }])
		expect([source.files, cloud.files]).toEqual(before)

		expect(await host.scan()).toMatchObject({ synced: [], failed: [], sharedNotes: [] })
	})

	test('a scan uploads nothing from it, not even a new file, which stays where it is', async () => {
		const { source, cloud, host } = await startHost()
		const before = [source.files, cloud.files]
		const first = await host.agent('printf mine > design/mine.txt')
		const second = await host.scan()

		expect([source.files, cloud.files]).toEqual(before)
		expect([first.synced, second.synced, cloud.applied]).toEqual([[], [], []])
		expect(await host.files()).toEqual({ ...originals, 'design/mine.txt': 'mine' })
		expect(first.sharedNotes.join('\n')).toContain('only this host has them')
		expect(first.sharedNotes.join('\n')).toContain('- design/mine.txt')
		expect(second.sharedNotes).toEqual([])
	})
})

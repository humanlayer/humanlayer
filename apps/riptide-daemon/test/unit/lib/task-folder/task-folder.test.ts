import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { MAX_ARTIFACT_TEXT_BYTES } from '@humanlayer/session-sdk-artifacts'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import type { ArtifactData } from '@/collections/types'
import { hashText, moveFolderInto } from '@/lib/task-folder/files'
import { TaskFolder } from '@/lib/task-folder/task-folder'

import { createUniqueTempDir } from '../../../helpers/concurrency'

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
	test('moves a nested file to the trash with its folders', async () => {
		const row = s3Row('uploads/b.png', 'pixels')
		await folder.applyRow(row)

		await folder.applyDelete(row)

		await expect(stat(pathOf('uploads/b.png'))).rejects.toThrow()
		expect(await read('.trash/uploads/b.png')).toBe('pixels')
	})

	test('leaves a file that holds an edit the cloud does not have', async () => {
		await writeAndSave('notes.md', 'v1')
		await write('notes.md', 'v2')

		await folder.applyDelete(textRow('notes.md', 'v1', { is_deleted: true }))

		expect(await read('notes.md')).toBe('v2')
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
})

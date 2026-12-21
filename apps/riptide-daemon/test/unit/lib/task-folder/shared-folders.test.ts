import { createHash } from 'node:crypto'
import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { ArtifactData } from '@/collections/types'
import { folderNotes } from '@/lib/artifact-sync-utils'
import { TaskFolder } from '@/lib/task-folder/task-folder'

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
})

afterEach(async () => {
	await host.settle()
	await rm(root, { recursive: true, force: true })
})

const shareDesign = () => cloud.share('design', source, 'tokens')
const own = { 'plan.md': 'the plan', 'notes.md': 'some notes' }
const shared = { 'design/colors.txt': 'blue', 'design/icons/close.md': '<svg/>' }
const ownInCloud = { 'plan.md': 'artifact-1: the plan', 'notes.md': 'artifact-2: some notes' }
const sharedInCloud = { 'tokens/colors.txt': 'artifact-1: blue', 'tokens/icons/close.md': 'artifact-2: <svg/>' }

/** Nothing that happens on this host may change the source, or save a shared file in this task. */
const expectCloudUnchanged = () => {
	expect(source.files).toEqual(sharedInCloud)
	expect(cloud.files).toEqual(ownInCloud)
}
const trash = async () => {
	const folder = join(host.path, '.trash')
	const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => [])
	const files = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))
	const contents = files.sort().map(async (file) => [file.slice(folder.length + 1), await readFile(file, 'utf8')])
	return Object.fromEntries(await Promise.all(contents))
}
const isWritable = async (name: string) => ((await stat(join(host.path, name))).mode & 0o200) !== 0

/** The disk tells these apart only on some systems. */
const isOneFileInAnyCase = async () => {
	await writeFile(join(root, 'Case.txt'), '')
	return readFile(join(root, 'case.txt')).then(
		() => true,
		() => false,
	)
}

describe('a folder of that name that is only on this host', () => {
	test('keeps its files, and gives way where the source has a file', async () => {
		await host.shell('mkdir design && printf mine > design/mine.txt && printf green > design/colors.txt')
		await shareDesign()

		expect(await host.files()).toEqual({ ...own, ...shared, 'design/mine.txt': 'mine' })
		expect(await trash()).toEqual({ 'design/colors.txt': 'green' })
		const { sharedNotes } = await host.scan()
		expect(sharedNotes.join('\n')).toContain('- design/colors.txt (your version is now .trash/design/colors.txt)')
		expect(sharedNotes.join('\n')).toContain('- design/mine.txt')
		expectCloudUnchanged()
	})

	test('a file that this task just deleted there goes to the trash, as everywhere else', async () => {
		cloud.save('design/old.txt', 'old')
		await host.settle()
		host.isOffline = true
		cloud.delete('design/old.txt')
		cloud.shares = [{ name: 'design', source, path: 'tokens' }]
		await host.catchUp()

		expect(await host.files()).toEqual({ ...own, ...shared })
		expect(await trash()).toEqual({ 'design/old.txt': 'old' })
		expect((await host.scan()).sharedNotes).toEqual([])
		expect(cloud.files).toEqual(ownInCloud)
	})

	test('another spelling of the name is the same folder to every host', async () => {
		await shareDesign()
		await host.shell('mkdir -p DESIGN && printf mine > DESIGN/mine.txt')
		const { synced, sharedNotes } = await host.scan()

		expect(synced).toEqual([])
		expect(sharedNotes.join('\n')).toMatch(/- design\/mine\.txt/i)
		expectCloudUnchanged()
	})
})

describe('the end of a share', () => {
	test('stops sharing: the files go away, and what an agent made stays or is in the trash', async () => {
		await shareDesign()
		await host.shell(
			'printf mine > design/mine.txt && chmod +w design/colors.txt && printf green > design/colors.txt',
		)
		await cloud.unshare('design')

		expect(await host.files()).toEqual({ ...own, 'design/mine.txt': 'mine' })
		expect(await trash()).toEqual({ 'design/colors.txt': 'green' })
		expect(source.files).toEqual(sharedInCloud)

		const { synced, changes, sharedNotes } = await host.scan()
		expect(sharedNotes.join('\n')).toContain('design/colors.txt (your version is now .trash/design/colors.txt)')
		expect(synced.map((result) => result.fileName)).toEqual(['design/mine.txt'])
		expect(changes).toMatchObject({ moved: [], deleted: [] })
		expect(cloud.files).toEqual({ ...ownInCloud, 'design/mine.txt': 'artifact-3: mine' })
	})

	test('an untouched folder leaves nothing behind, and its name is free again', async () => {
		await shareDesign()
		await cloud.unshare('design')
		expect(await host.files()).toEqual(own)
		expect(await host.exists('design')).toBe(false)
		expect(await trash()).toEqual({})

		await host.agent('mkdir design && printf new > design/colors.txt')
		expect(cloud.files).toEqual({ ...ownInCloud, 'design/colors.txt': 'artifact-3: new' })
	})

	test('a user who may no longer open the source loses the files, also after a restart', async () => {
		await shareDesign()
		await host.restart()
		expect(await host.files()).toEqual({ ...own, ...shared })

		host.canOpenSources = false
		host.deliverShares()
		await host.settle()
		expect(await host.files()).toEqual(own)
		expect(await trash()).toEqual({})

		host.canOpenSources = true
		host.deliverShares()
		await host.settle()
		expect(await host.files()).toEqual({ ...own, ...shared })
		expect((await host.scan()).sharedNotes).toEqual([])
		expectCloudUnchanged()
	})

	test('the files go away while the source folder is deleted or has another name', async () => {
		await shareDesign()
		source.delete('tokens/colors.txt')
		source.move('tokens/icons/close.md', 'old-tokens/icons/close.md')
		await host.settle()
		expect(await host.files()).toEqual(own)
		expect(await host.exists('design')).toBe(false)

		source.restore('tokens/colors.txt')
		source.move('old-tokens/icons/close.md', 'tokens/icons/close.md')
		await host.settle()
		expect(await host.files()).toEqual({ ...own, ...shared })
		expect(await trash()).toEqual({})
	})

	test('another source under the same name replaces the files', async () => {
		await shareDesign()
		const other = new ArtifactCloud()
		other.save('v2/colors.txt', 'purple')
		cloud.shares = [{ name: 'design', source: other, path: 'v2' }]
		host.deliverShares()
		await host.settle()
		expect(await host.files()).toEqual({ ...own, 'design/colors.txt': 'purple' })
		expect(await trash()).toEqual({})
	})
})

describe('moving files in and out', () => {
	test.each([
		['as a new file', 'mv plan.md design/', 'design/plan.md'],
		['under another name', 'mkdir design/docs && mv plan.md design/docs/p.md', 'design/docs/p.md'],
		['over a shared file', 'mv -f plan.md design/colors.txt', 'design/colors.txt'],
	])('a file of this task that is moved in %s goes back, and is not deleted', async (_, command, from) => {
		await shareDesign()
		const { changes, sharedNotes } = await host.agent(command)

		expect(await host.files()).toEqual({ ...own, ...shared })
		expect(changes).toEqual({ moved: [], deleted: [], failure: undefined })
		expect(sharedNotes.join('\n')).toContain(`- ${from} is plan.md again`)
		expectCloudUnchanged()
		expect((await host.agent('rm plan.md')).changes.deleted).toEqual(['plan.md'])
	})

	test('a file of this task that is moved in before this host heard of the share goes back once it has', async () => {
		host.isOffline = true
		await shareDesign()
		const { changes } = await host.agent('mkdir design && mv plan.md design/plan.md')
		expect(changes.moved).toEqual([])
		expect(cloud.files).toEqual(ownInCloud)

		await host.catchUp()
		const { sharedNotes } = await host.scan()
		expect(await host.files()).toEqual({ ...own, ...shared })
		expect(sharedNotes.join('\n')).toContain('- design/plan.md is plan.md again')
		expectCloudUnchanged()
	})

	test('a file that was edited and then moved in stays in both places', async () => {
		await shareDesign()
		const { changes, sharedNotes } = await host.agent('printf edited > plan.md && mv plan.md design/plan.md')

		expect(changes.deleted).toEqual([])
		expect(sharedNotes.join('\n')).toContain('- design/plan.md')
		expect(await host.files()).toMatchObject({ 'design/plan.md': 'edited' })
		await host.scan()
		expectCloudUnchanged()
	})

	test('a copy in a shared folder does not undo a later rm', async () => {
		await shareDesign()
		await host.agent('cp plan.md design/plan.md')
		const { changes, sharedNotes } = await host.agent('rm plan.md')
		expect(changes.deleted).toEqual(['plan.md'])
		expect(sharedNotes).toEqual([])
		expect(await host.files()).toMatchObject({ 'design/plan.md': 'the plan' })
	})

	test('a shared file that is moved or copied out comes back, and the copy is an ordinary file', async () => {
		await shareDesign()
		const { synced, sharedNotes } = await host.agent(
			'mkdir mine && mv design/colors.txt mine/ && cp design/icons/close.md mine/',
		)
		const copies = { 'mine/colors.txt': 'blue', 'mine/close.md': '<svg/>' }

		expect(await host.files()).toEqual({ ...own, ...shared, ...copies })
		expect(synced.map((result) => result.fileName).sort()).toEqual(Object.keys(copies).sort())
		expect(sharedNotes.join('\n')).toContain('- design/colors.txt (it was removed)')
		expect([await isWritable('mine/colors.txt'), await isWritable('mine/close.md')]).toEqual([true, true])
		expect(await isWritable('design/icons/close.md')).toBe(false)
		expect(source.files).toEqual(sharedInCloud)
	})

	test('a copy that cp makes is read-only until the next scan, and one that cat makes is not', async () => {
		await shareDesign()
		await expect(host.shell('cp design/colors.txt cp.txt && echo more >> cp.txt')).rejects.toThrow()
		await host.shell('cat design/colors.txt > cat.txt && echo more >> cat.txt')
		expect(await host.files()).toMatchObject({ 'cp.txt': 'blue', 'cat.txt': 'bluemore\n' })
	})

	test('a shared folder that is moved into another folder comes back, and leaves a copy', async () => {
		await shareDesign()
		await host.agent('mkdir archive && mv plan.md archive/ && mv design archive/')

		expect(await host.files()).toEqual({
			'notes.md': 'some notes',
			'archive/plan.md': 'the plan',
			'archive/design/colors.txt': 'blue',
			'archive/design/icons/close.md': '<svg/>',
			...shared,
		})
		expect(cloud.files).toMatchObject({ 'archive/plan.md': 'artifact-1: the plan' })
		expect(source.files).toEqual(sharedInCloud)
	})
})

describe('things in the way', () => {
	test('a link to another folder is replaced, and nothing is written through it', async () => {
		await shareDesign()
		const outside = join(root, 'outside')
		await mkdir(outside)
		await writeFile(join(outside, 'colors.txt'), 'theirs')
		await host.agent(`rm -rf design && ln -s '${outside}' design`)

		expect(await host.files()).toEqual({ ...own, ...shared })
		expect(await readdir(outside)).toEqual(['colors.txt'])
		expect(await readFile(join(outside, 'colors.txt'), 'utf8')).toBe('theirs')

		await host.shell(`rm -rf design && ln -s '${outside}' design`)
		await cloud.unshare('design')
		expect(await readFile(join(outside, 'colors.txt'), 'utf8')).toBe('theirs')
	})

	test('a link in place of the trash is not followed, and the edit stays', async () => {
		await shareDesign()
		const outside = join(root, 'outside')
		await mkdir(outside)
		await host.agent(`chmod +w design/colors.txt && printf green > design/colors.txt && ln -s '${outside}' .trash`)

		expect(await readdir(outside)).toEqual([])
		expect(await host.files()).toMatchObject({ 'design/colors.txt': 'green' })
		await cloud.unshare('design')
		expect(await readdir(outside)).toEqual([])
		expect(await host.files()).toMatchObject({ 'design/colors.txt': 'green' })
		expectCloudUnchanged()
	})

	test('a file of this task is not moved back through a link', async () => {
		cloud.save('docs/a.md', 'a')
		await host.settle()
		await shareDesign()
		const outside = join(root, 'outside')
		await mkdir(outside)
		await host.agent(`mv docs/a.md design/a.md && rmdir docs && ln -s '${outside}' docs`)

		expect(await readdir(outside)).toEqual([])
		expect(await host.files()).toMatchObject({ 'design/a.md': 'a' })
	})

	test('a file where a folder belongs, and a folder where a file belongs', async () => {
		await shareDesign()
		await host.agent(
			'rm -rf design/icons design/colors.txt && printf x > design/icons && mkdir design/colors.txt && printf y > design/colors.txt/y',
		)
		expect(await host.files()).toEqual({ ...own, ...shared })
		expect(await trash()).toEqual({ 'design/icons': 'x', 'design/colors.txt/y': 'y' })
		expectCloudUnchanged()
	})

	test('two names that this disk cannot tell apart settle down', async () => {
		source.save('tokens/Colors.txt', 'BLUE')
		await shareDesign()
		const files = (await isOneFileInAnyCase())
			? { 'design/Colors.txt': 'BLUE' }
			: { 'design/Colors.txt': 'BLUE', 'design/colors.txt': 'blue' }
		expect(await host.files()).toEqual({ ...own, 'design/icons/close.md': '<svg/>', ...files })
		expect((await host.scan()).sharedNotes).toEqual([])
		expect(await trash()).toEqual({})
	})
})

describe('the list of shared folders that the plugins read', () => {
	/** Its name and format are shared with the session SDK, which skips the folders it names. */
	const list = () =>
		readFile(join(host.path, '.humanlayer-shared-folders.json'), 'utf8').then(JSON.parse, () => undefined)

	test('follows a share and its end, and is never sent', async () => {
		expect(await list()).toBeUndefined()

		await shareDesign()
		expect(await list()).toEqual({ folders: ['design'] })
		await host.restart()
		expect(await list()).toEqual({ folders: ['design'] })
		expect((await host.scan()).synced).toEqual([])
		expectCloudUnchanged()

		await cloud.unshare('design')
		expect(await list()).toBeUndefined()
		expect((await host.scan()).synced).toEqual([])
		expect(cloud.files).toEqual(ownInCloud)
	})

	test.each([
		['leaves a folder out', '{"folders":[]}'],
		['names another folder', '{"folders":["xesign"]}\\n'],
	])('is written again when an agent changes it so that it %s', async (_, text) => {
		await shareDesign()
		await host.agent(`printf '${text}' > .humanlayer-shared-folders.json`)
		expect(await list()).toEqual({ folders: ['design'] })
	})

	test('is written again when the whole task folder was removed', async () => {
		await shareDesign()
		await host.agent(`cd / && rm -rf '${host.path}'`)
		expect(await host.files()).toEqual({ ...own, ...shared })
		expect(await list()).toEqual({ folders: ['design'] })
	})
})

describe('a folder in a shared folder that cannot be read', () => {
	test('holds up nothing else, and the agent hears about it once', async () => {
		await shareDesign()
		const edit = 'chmod +w design/colors.txt && printf green > design/colors.txt && chmod 000 design/icons'
		try {
			const notes = folderNotes(await host.agent(`${edit} && echo new > new.md`)).join('\n')
			expect(notes).toContain('Could not read:\n- design/icons\n')
			expect(notes).toContain('- design/colors.txt (your version is now .trash/design/colors.txt)')

			const later = folderNotes(await host.agent('rm notes.md')).join('\n')
			expect(later).not.toContain('Could not read')
			expect(later).toContain('Deleted in the cloud too')
		} finally {
			await chmod(join(host.path, 'design/icons'), 0o755)
		}
		expect(cloud.files).toEqual({ 'plan.md': 'artifact-1: the plan', 'new.md': 'artifact-3: new\n' })
		expect(source.files).toEqual(sharedInCloud)
		await host.scan()
		expect(await host.files()).toEqual({ 'plan.md': 'the plan', 'new.md': 'new\n', ...shared })
	})
})

describe('a host that is away', () => {
	test('keeps the files after a restart, uploads nothing, and catches up later', async () => {
		await shareDesign()
		host.isOffline = true
		await host.restart()
		const { synced, failed, changes } = await host.agent(
			'chmod +w design/colors.txt && printf green > design/colors.txt && rm -f design/icons/close.md && printf mine > design/mine.txt',
		)
		expect([synced, failed, changes]).toEqual([[], [], { moved: [], deleted: [] }])
		expect(await host.files()).toEqual({ ...own, 'design/colors.txt': 'green', 'design/mine.txt': 'mine' })

		await host.catchUp()
		expect(await host.files()).toEqual({ ...own, ...shared, 'design/mine.txt': 'mine' })
		expect(await trash()).toEqual({ 'design/colors.txt': 'green' })
		expectCloudUnchanged()
	})

	test('does not blame an agent for a file that went away while no daemon ran', async () => {
		await shareDesign()
		await host.shell('rm -f design/colors.txt')
		await host.restart()
		expect(await host.files()).toEqual({ ...own, ...shared })
		expect((await host.scan()).sharedNotes).toEqual([])
	})

	test('writes everything again when the whole task folder was removed', async () => {
		await shareDesign()
		const { changes } = await host.agent(`rm -rf '${host.path}'`.replace('rm', 'cd / && rm'))
		expect(changes.deleted).toEqual([])
		expect(await host.files()).toEqual({ ...own, ...shared })
		expectCloudUnchanged()
	})
})

describe('what an agent hears after its Write or Edit tool', () => {
	test('its version is in the trash, and the original is back', async () => {
		await shareDesign()
		await host.shell('chmod +w design/colors.txt && printf green > design/colors.txt')
		const note = await host.writeHook('design/colors.txt')
		expect(note).toContain('design/colors.txt (your version is now .trash/design/colors.txt)')
		expect(note).toContain(`tokens/ in the task "Design system" (${source.taskId})`)
		expect(await host.files()).toEqual({ ...own, ...shared })
	})

	test('a new file stays on this host only', async () => {
		await shareDesign()
		await host.shell('printf mine > design/mine.txt')
		expect(await host.writeHook('design/mine.txt')).toContain('- design/mine.txt')
		expect(await host.files()).toMatchObject({ 'design/mine.txt': 'mine' })
		expect(await host.writeHook('plan.md')).toBeUndefined()
	})

	test('a patch to a shared file is undone like any other change', async () => {
		await shareDesign()
		await host.shell('chmod +w design/colors.txt && printf green > design/colors.txt')
		const { synced, sharedNotes } = await host.scan({ editedPaths: ['design/colors.txt'] })
		expect(synced).toEqual([])
		expect(sharedNotes).toHaveLength(1)
		expect(await host.files()).toEqual({ ...own, ...shared })
		expectCloudUnchanged()
	})
})

describe('files in S3', () => {
	const bucket = new Map<string, string>()
	/** Signed URLs come once this resolves. */
	let urlGate: Promise<void> = Promise.resolve()
	let folder: TaskFolder
	const storagePath = () => join(root, 'artifacts', 'task')
	const read = (name: string) => readFile(join(storagePath(), name), 'utf8').catch(() => undefined)
	const design = { name: 'design', sourceTaskId: 'source', sourcePath: 'tokens' }
	const image = (content: string): ArtifactData => {
		bucket.set('image', content)
		return {
			id: 'image',
			file_name: 'tokens/logo.png',
			content: '',
			content_hash: createHash('sha256').update(content).digest('hex'),
			task_slug: 'source',
			storage_type: 's3',
			s3_key: 'key',
			is_deleted: false,
		}
	}

	beforeEach(async () => {
		bucket.clear()
		urlGate = Promise.resolve()
		folder = new TaskFolder(
			{ storagePath: storagePath(), recordPath: join(root, 'artifact-records', 'task.json') },
			async (row) => {
				await urlGate
				const content = bucket.get(row.id)
				if (content === undefined) throw new Error('no such object')
				return `data:application/octet-stream,${encodeURIComponent(content)}`
			},
			{ firstWaitMs: 1, stallMs: 1_000 },
		)
		await folder.setSharedFolders([design])
	})
	afterEach(() => folder.flush())

	test('are downloaded, and again when an agent removes or changes one', async () => {
		await folder.shared.setFiles('design', [image('pixels')])
		expect(await folder.missing(1_000)).toEqual([])
		expect(await read('design/logo.png')).toBe('pixels')

		await rm(join(storagePath(), 'design/logo.png'))
		expect(await folder.restoreSharedFolders()).toMatchObject({ undone: [{ path: 'design/logo.png' }] })
		expect(await read('design/logo.png')).toBe('pixels')

		await chmod(join(storagePath(), 'design/logo.png'), 0o644)
		await writeFile(join(storagePath(), 'design/logo.png'), 'scribbles')
		expect(await folder.restoreSharedFolders()).toMatchObject({
			undone: [{ path: 'design/logo.png', trashed: '.trash/design/logo.png' }],
		})
		expect([await read('design/logo.png'), await read('.trash/design/logo.png')]).toEqual(['pixels', 'scribbles'])
	})

	test('a file whose bytes are not there yet is missing, and the older version stays until they are', async () => {
		await folder.shared.setFiles('design', [image('old pixels')])
		await folder.missing(1_000)
		const newer = image('new pixels')
		bucket.clear()
		await folder.shared.setFiles('design', [newer])
		expect(await folder.missing(1_000)).toEqual(['design/logo.png'])
		expect(await read('design/logo.png')).toBe('old pixels')

		image('new pixels')
		folder.retryMissing()
		expect(await folder.missing(1_000)).toEqual([])
		expect(await read('design/logo.png')).toBe('new pixels')
		expect(await folder.restoreSharedFolders()).toMatchObject({ undone: [] })
	})

	test('a download that ends after the file is no longer shared writes nothing', async () => {
		const setting = folder.shared.setFiles('design', [image('pixels')])
		await folder.setSharedFolders([])
		await setting
		await folder.missing(1_000)
		expect(await read('design/logo.png')).toBeUndefined()
		expect(await folder.missing(0)).toEqual([])
	})

	test('a download that is running when the share ends writes nothing', async () => {
		let openGate = () => {}
		urlGate = new Promise((resolve) => (openGate = resolve))
		await folder.shared.setFiles('design', [image('pixels')])
		expect(await folder.missing(0)).toEqual(['design/logo.png'])

		await folder.setSharedFolders([])
		openGate()
		await folder.missing(1_000)

		expect(await read('design/logo.png')).toBeUndefined()
		expect(folder.shared.contains('design/logo.png')).toBe(false)
		expect(await folder.missing(0)).toEqual([])
	})
})

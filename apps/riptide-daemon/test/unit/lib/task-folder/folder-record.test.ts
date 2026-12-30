import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { FolderRecord } from '@/lib/task-folder/folder-record'

import { createUniqueTempDir } from '../../../helpers/concurrency'

/** Makes the next writes fail, and runs `during` in each failing one. */
const failing = vi.hoisted(() => ({ writes: 0, during: () => {} }))
vi.mock('node:fs/promises', async (importOriginal) => {
	const fs = await importOriginal<typeof import('node:fs/promises')>()
	const writeFile = (async (...args: Parameters<typeof fs.writeFile>) => {
		if (failing.writes === 0) return fs.writeFile(...args)
		failing.writes--
		failing.during()
		throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' })
	}) as typeof fs.writeFile
	return { ...fs, default: { ...fs, writeFile }, writeFile }
})

let file: string

beforeEach(async () => {
	file = join(await createUniqueTempDir('folder-record-test'), 'task.json')
	failing.writes = 0
	failing.during = () => {}
})

afterEach(async () => {
	await rm(join(file, '..'), { recursive: true, force: true })
})

const entry = (hash: string) => ({ artifactId: `artifact-${hash}`, hash, version: '' })
const onDisk = async () => Object.keys(JSON.parse(await readFile(file, 'utf8')) as object).sort()

test('a failed save, and a change made while it failed, are both written once a save works', async () => {
	const record = await FolderRecord.load(file)
	failing.writes = 1
	failing.during = () => record.set('during.md', entry('during'))

	record.set('first.md', entry('first'))
	await record.flush()

	expect(await onDisk()).toEqual(['during.md', 'first.md'])
})

test('a save that keeps failing ends, and the next flush writes the latest state', async () => {
	const record = await FolderRecord.load(file)
	failing.writes = 100
	record.set('first.md', entry('first'))
	await record.flush()

	failing.writes = 0
	await record.flush()

	expect(await onDisk()).toEqual(['first.md'])
})

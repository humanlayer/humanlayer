import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import type { ArtifactData } from '@/collections/types'
import { ArtifactDownloadError } from '@/lib/task-folder/download'
import { TaskFolder } from '@/lib/task-folder/task-folder'

import { createUniqueTempDir } from '../../../helpers/concurrency'

const sha256 = (content: string) => createHash('sha256').update(content).digest('hex')

type Answer = (response: ServerResponse) => unknown

let root: string
let folder: TaskFolder
let close: () => void
/** What file storage does with each request. The last one repeats. */
let answers: Answer[]
/** The path of each request: the number of the signed URL it used. */
let requests: string[]
let getUrl: () => Promise<string>

const send =
	(content: string): Answer =>
	(response) =>
		response.end(content)
const refuse =
	(status: number, code: string): Answer =>
	(response) =>
		response.writeHead(status).end(`<Error><Code>${code}</Code></Error>`)
const sendHalf: Answer = (response) =>
	response.writeHead(200, { 'content-length': '1000' }).write('only the first part', () => response.destroy())
const sendHalfThenNothing: Answer = (response) =>
	response.writeHead(200, { 'content-length': '1000' }).write('only the first part')

const rowFor = (content: string, change: Partial<ArtifactData> = {}) =>
	({
		id: 'artifact-1',
		file_name: 'images/shot.png',
		content: '',
		content_hash: sha256(content),
		storage_type: 's3',
		is_deleted: false,
		...change,
	}) as ArtifactData
const storagePath = () => join(root, 'artifacts', 'task')
const incomingPath = () => join(root, 'artifacts', '.incoming')
const read = () => readFile(join(storagePath(), 'images', 'shot.png'), 'utf8')

const openTaskFolder = () =>
	new TaskFolder({ storagePath: storagePath(), recordPath: join(root, 'record.json') }, () => getUrl(), {
		firstWaitMs: 1,
		stallMs: 200,
	})

beforeEach(async () => {
	root = await createUniqueTempDir('download-test')
	await mkdir(storagePath(), { recursive: true })
	answers = []
	requests = []
	const server = createServer((request, response) => {
		requests.push(request.url ?? '')
		const answer = answers.length > 1 ? answers.shift() : answers[0]
		answer?.(response)
	})
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
	close = () => {
		server.closeAllConnections()
		server.close()
	}
	let urls = 0
	getUrl = async () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/${++urls}`
	folder = openTaskFolder()
})

afterEach(async () => {
	close()
	await folder.flush()
	await rm(root, { recursive: true, force: true })
})

describe('a download', () => {
	test.each([
		['a refused URL', refuse(403, 'AccessDenied')],
		['other bytes', send('the version before')],
		['a connection cut halfway', sendHalf],
		['a transfer that stops halfway', sendHalfThenNothing],
		['bytes that are not there yet', refuse(404, 'NoSuchKey')],
	])('tries again with a new URL after %s', async (_name, failure) => {
		answers = [failure, send('pixels')]

		await folder.applyRow(rowFor('pixels'))

		expect(await read()).toBe('pixels')
		expect(requests).toEqual(['/1', '/2'])
		expect(await folder.missing(0)).toEqual([])
		expect(await readdir(incomingPath())).toEqual([])
	})

	test('takes bytes it cannot check, for an artifact whose hash is not of its bytes', async () => {
		answers = [send('pixels')]
		await folder.applyRow(rowFor('', { content_hash: 'an-imported-image-has-a-base64url-hash' }))
		expect(await read()).toBe('pixels')
	})

	test('leaves the old file in place until the new one is complete', async () => {
		answers = [send('v1')]
		await folder.applyRow(rowFor('v1'))
		const seen: string[] = []
		const finishSlowly: Answer = async (response) => {
			response.writeHead(200).write('v2, ')
			await new Promise((resolve) => setTimeout(resolve, 20))
			seen.push(await read())
			response.end('complete')
		}
		answers = [sendHalf, finishSlowly]

		await folder.applyRow(rowFor('v2, complete'))

		expect(seen).toEqual(['v1'])
		expect(await read()).toBe('v2, complete')
	})
})

describe('a download that keeps failing', () => {
	test('gives up after five tries, keeps the old file, and names the missing one', async () => {
		answers = [send('v1')]
		await folder.applyRow(rowFor('v1'))
		answers = [refuse(400, 'ExpiredToken')]

		const error = await folder.applyRow(rowFor('v2')).catch((cause: unknown) => cause)

		expect(error).toBeInstanceOf(ArtifactDownloadError)
		expect(error).toMatchObject({ cause: { status: 400, code: 'ExpiredToken' } })
		expect(requests).toHaveLength(1 + 5)
		expect(await read()).toBe('v1')
		expect(await folder.missing(0)).toEqual(['images/shot.png'])
		expect(await readdir(incomingPath())).toEqual([])
	})

	test('is tried once more with each scan', async () => {
		answers = [refuse(404, 'NoSuchKey')]
		await expect(folder.applyRow(rowFor('pixels'))).rejects.toThrow()

		await folder.scan(async () => undefined)
		await vi.waitFor(() => expect(requests).toHaveLength(6))
		expect(await folder.missing(0)).toEqual(['images/shot.png'])
		answers = [send('pixels')]
		await vi.waitFor(async () => {
			await folder.scan(async () => undefined)
			expect(await folder.missing(0)).toEqual([])
		})

		expect(await read()).toBe('pixels')
	})

	test('stops at once when the API refuses to give a URL', async () => {
		let asked = 0
		getUrl = async () => {
			asked++
			throw Object.assign(new Error('No such artifact'), { status: 404 })
		}

		await expect(folder.applyRow(rowFor('pixels'))).rejects.toBeInstanceOf(ArtifactDownloadError)

		expect(asked).toBe(1)
	})

	test('is no longer missing once this host saves the file, or the artifact is deleted', async () => {
		answers = [refuse(404, 'NoSuchKey')]
		await expect(folder.applyRow(rowFor('pixels'))).rejects.toThrow()
		await folder.save('images/shot.png', sha256('mine'), async () => ({ artifactId: 'artifact-1' }))
		expect(await folder.missing(0)).toEqual([])

		await expect(folder.applyRow(rowFor('pixels'))).rejects.toThrow()
		await folder.applyDelete(rowFor('pixels', { is_deleted: true }))
		expect(await folder.missing(0)).toEqual([])
	})
})

describe('the missing files', () => {
	test('include one that is still on its way after the wait', async () => {
		let finish = () => {}
		answers = [
			(response) => {
				finish = () => response.end('pixels')
			},
		]
		const applied = folder.applyRow(rowFor('pixels'))
		await vi.waitFor(() => expect(requests).toHaveLength(1))

		expect(await folder.missing(1)).toEqual(['images/shot.png'])
		finish()
		expect(await folder.missing(5_000)).toEqual([])
		await applied
	})

	test('leave out one that arrives when it is tried again', async () => {
		answers = [refuse(404, 'NoSuchKey')]
		await expect(folder.applyRow(rowFor('pixels'))).rejects.toThrow()

		answers = [send('pixels')]
		folder.retryMissing()
		expect(await folder.missing(5_000)).toEqual([])
		expect(await read()).toBe('pixels')
	})
})

test('a file that a crash left behind goes away after a day', async () => {
	await mkdir(incomingPath(), { recursive: true })
	await writeFile(join(incomingPath(), 'old'), 'part')
	await writeFile(join(incomingPath(), 'recent'), 'part')
	const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
	await utimes(join(incomingPath(), 'old'), twoDaysAgo, twoDaysAgo)

	folder = openTaskFolder()

	await vi.waitFor(() => expect(stat(join(incomingPath(), 'old'))).rejects.toThrow())
	expect(await readdir(incomingPath())).toEqual(['recent'])
})

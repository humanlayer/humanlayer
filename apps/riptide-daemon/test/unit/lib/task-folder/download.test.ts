import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, test } from 'vitest'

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

const image = { id: 'artifact-1', file_name: 'images/shot.png', content: '', storage_type: 's3' }
const rowFor = (content: string) => ({ ...image, content_hash: sha256(content) }) as ArtifactData
const storagePath = () => join(root, 'artifacts', 'task')
const incomingPath = () => join(root, 'artifacts', '.incoming')
const read = () => readFile(join(storagePath(), 'images', 'shot.png'), 'utf8')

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
	const getUrl = async () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/${++urls}`
	const paths = { storagePath: storagePath(), recordPath: join(root, 'record.json') }
	folder = new TaskFolder(paths, getUrl, { firstWaitMs: 1, stallMs: 200 })
})

afterEach(async () => {
	close()
	await folder.flush()
	await rm(root, { recursive: true, force: true })
})

test.each([
	['a refused URL', refuse(403, 'AccessDenied')],
	['other bytes', send('the version before')],
	['a connection cut halfway', sendHalf],
])('a download tries again with a new URL after %s', async (_name, failure) => {
	answers = [failure, send('pixels')]

	await folder.applyRow(rowFor('pixels'))

	expect(await read()).toBe('pixels')
	expect(requests).toEqual(['/1', '/2'])
	expect(await readdir(incomingPath())).toEqual([])
})

test('a download that keeps failing gives up, keeps the old file, and names the missing one', async () => {
	answers = [send('v1')]
	await folder.applyRow(rowFor('v1'))
	answers = [refuse(400, 'ExpiredToken')]

	await expect(folder.applyRow(rowFor('v2'))).rejects.toBeInstanceOf(ArtifactDownloadError)

	expect(await read()).toBe('v1')
	expect(await folder.missing(0)).toEqual(['images/shot.png'])
	expect(await readdir(incomingPath())).toEqual([])
})

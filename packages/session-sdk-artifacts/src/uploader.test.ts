import { appendFile, chmod, mkdir, mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { buffer } from 'node:stream/consumers'

import { classifyRpcError, isRetry, rpcCall } from '@humanlayer/session-sdk-base'
import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { sha256File } from './hash.ts'
import { MAX_ARTIFACT_TEXT_BYTES } from './rules.ts'
import { ArtifactUploader, type UploaderHost } from './uploader.ts'

/** By path: what happens to the file right after the next lstat of it, to swap it once the uploader looked. */
const afterLstat = vi.hoisted(() => new Map<string, () => Promise<void>>())

vi.mock('node:fs/promises', async (importOriginal) => {
	const fs = await importOriginal<typeof import('node:fs/promises')>()
	const lstat = (async (...args: Parameters<typeof fs.lstat>) => {
		const stats = await fs.lstat(...args)
		const change = afterLstat.get(String(args[0]))
		afterLstat.delete(String(args[0]))
		await change?.()
		return stats
	}) as typeof fs.lstat
	return { ...fs, default: { ...fs, lstat }, lstat }
})

interface Answer {
	status: number
	body?: string
}

const UPSERT = '/rpc/daemon/v1/artifacts/upsert'
const CREATE_UPLOAD = '/rpc/daemon/v1/artifacts/createUpload'
const REQUEST_UPLOAD = '/rpc/daemon/v1/artifacts/requestUpload'
const SAVE_UPLOAD = '/rpc/daemon/v1/artifacts/saveUpload'
const ok: Answer = { status: 200 }
const refusal = (status: number, code: string, message: string): Answer => ({
	status,
	body: JSON.stringify({ code, message }),
})

/** The API and file storage in one server. `script` gives the answers for the first requests to a path. */
async function startCloud(script: Record<string, Answer[]> = {}) {
	const requests: Array<{ path: string; body: Buffer; checksum: unknown }> = []
	let onRequest: (path: string) => unknown = () => undefined
	const server = createServer(async (request, response) => {
		const path = request.url ?? ''
		requests.push({ path, body: await buffer(request), checksum: request.headers['x-amz-checksum-sha256'] })
		await onRequest(path)
		const { status, body } = script[path]?.shift() ?? ok
		const saved = { artifactId: 'artifact-1', uploadUrl: `${origin}/storage` }
		response.writeHead(status).end(body ?? JSON.stringify(saved))
	})
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
	onTestFinished(() => {
		server.closeAllConnections()
		server.close()
	})
	const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
	return {
		origin,
		requests,
		bodiesOf: (path: string) => requests.filter((r) => r.path === path).map((r) => r.body.toString()),
		answerWith: (path: string, answer: Answer) => void (script[path] = [answer]),
		whenRequested: (act: (path: string) => unknown) => (onRequest = act),
	}
}

async function makeFile(name: string, content: string | Buffer) {
	const folder = await mkdtemp(join(tmpdir(), 'uploader-'))
	onTestFinished(() => rm(folder, { recursive: true, force: true }))
	const file = { name, path: join(folder, ...name.split('/')) }
	await mkdir(dirname(file.path), { recursive: true })
	await writeFile(file.path, content)
	return file
}

const callTo =
	(origin: string) =>
	<T>(path: string, body: unknown) =>
		rpcCall<T>({ api: origin, plane: 'daemon', path, body })

function makeUploader(origin: string, overrides: Partial<UploaderHost> = {}) {
	const saved = new Map<string, string>()
	const call = callTo(origin)
	const uploader = new ArtifactUploader({
		taskId: 'task-1',
		sessionId: 'session-1',
		backoff: { initialBackoffMs: 1, maxBackoffMs: 1 },
		log: () => undefined,
		upsert: (body) => call('artifacts/upsert', body),
		createUpload: (body) => call('artifacts/createUpload', body),
		operationFor: ({ path }) => ({ type: 'Write', contents: { file_path: path } }),
		findSaved: async ({ name }, version) =>
			saved.get(name) === (await version.hash()) ? { artifactId: 'artifact-1' } : undefined,
		save: async ({ name }, { hash }, upload) => {
			const result = await upload(async () => undefined)
			saved.set(name, hash)
			return result
		},
		...overrides,
	})
	onTestFinished(() => uploader.close())
	return uploader
}

/** Records whether the file was read for its hash. */
const watchReads = () => {
	const reads: string[] = []
	const findSaved: UploaderHost['findSaved'] = async ({ name }, version) => {
		reads.push(name)
		await version.hash()
		return undefined
	}
	return { reads, findSaved }
}

/** The daemon's rules: whatever another try can't fix refuses that one file. */
const refuseOneFile = {
	classify: (error) => {
		const action = classifyRpcError(error, 'daemon')
		return isRetry(action) ? action : { kind: 'skip' }
	},
} satisfies Partial<UploaderHost>

describe('a file', () => {
	it('is sent once, until its content changes', async () => {
		const cloud = await startCloud()
		const file = await makeFile('plan.md', '# Plan')
		const uploader = makeUploader(cloud.origin)

		expect(await uploader.send(file)).toEqual({ status: 'saved', artifactId: 'artifact-1', isStale: false })
		expect(await uploader.send(file)).toMatchObject({ status: 'unchanged' })
		await appendFile(file.path, '\nMore')
		expect(await uploader.send(file)).toMatchObject({ status: 'saved' })
		expect(cloud.bodiesOf(UPSERT)).toHaveLength(2)
	})

	it('goes to file storage under the hash of its bytes, when binary', async () => {
		const cloud = await startCloud()
		const file = await makeFile('shot.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))

		expect(await makeUploader(cloud.origin).send(file)).toMatchObject({ status: 'saved', artifactId: 'artifact-1' })
		const { contentHash } = JSON.parse(cloud.bodiesOf(CREATE_UPLOAD)[0] ?? '')
		expect(contentHash).toBe(await sha256File(file.path))
		expect(cloud.bodiesOf('/storage')).toHaveLength(1)
	})

	it.each([
		['plan.md', UPSERT],
		['shot.png', CREATE_UPLOAD],
	])('that is an old copy of a moved file is refused, and not sent again: %s', async (name, route) => {
		const cloud = await startCloud()
		const answer = { artifactId: 'artifact-1', uploadUrl: `${cloud.origin}/storage`, isStaleCopy: true }
		cloud.answerWith(route, { status: 200, body: JSON.stringify(answer) })
		const file = await makeFile(name, 'old')
		const uploader = makeUploader(cloud.origin)

		expect(await uploader.send(file)).toMatchObject({ status: 'refused' })
		expect(await uploader.send(file)).toMatchObject({ status: 'unchanged' })
		expect(cloud.requests).toHaveLength(1)
	})
})

describe('a binary file, when the server can save it after the upload', () => {
	const start = async (script: Record<string, Answer[]> = {}) => {
		const cloud = await startCloud(script)
		const signed = { uploadUrl: `${cloud.origin}/storage`, headers: { 'x-amz-checksum-sha256': 'signed' } }
		script[REQUEST_UPLOAD] ??= [{ status: 200, body: JSON.stringify(signed) }]
		const call = callTo(cloud.origin)
		const uploader = makeUploader(cloud.origin, {
			...refuseOneFile,
			saveAfterUpload: () => ({
				requestUpload: (body) => call('artifacts/requestUpload', body),
				saveUpload: (body) => call('artifacts/saveUpload', body),
			}),
		})
		return { cloud, uploader }
	}

	it('is saved once storage has the bytes, which it checks against the hash', async () => {
		const { cloud, uploader } = await start()
		expect(await uploader.send(await makeFile('shot.png', 'image'))).toMatchObject({ status: 'saved' })

		expect(cloud.requests.map(({ path }) => path)).toEqual([REQUEST_UPLOAD, '/storage', SAVE_UPLOAD])
		expect(cloud.requests[1]).toMatchObject({ body: Buffer.from('image'), checksum: 'signed' })
	})

	it.each([REQUEST_UPLOAD, SAVE_UPLOAD])('goes the older way to a server without %s', async (route) => {
		const { cloud, uploader } = await start({ [route]: [refusal(404, 'NOT_FOUND', 'Not found')] })
		expect(await uploader.send(await makeFile('shot.png', 'image'))).toMatchObject({ status: 'saved' })
		expect(cloud.bodiesOf(CREATE_UPLOAD)).toHaveLength(1)
	})
})

describe('a failing server', () => {
	it('gets five tries, and the next send starts again', async () => {
		const cloud = await startCloud({ [UPSERT]: Array.from({ length: 5 }, () => ({ status: 503 })) })
		const file = await makeFile('plan.md', '# Plan')
		const uploader = makeUploader(cloud.origin)

		expect(await uploader.send(file)).toEqual({ status: 'failed', reason: 'HTTP 503' })
		expect(cloud.bodiesOf(UPSERT)).toHaveLength(5)
		expect(await uploader.send(file)).toMatchObject({ status: 'saved' })
	})
})

describe('a refused file', () => {
	it('is not sent again until it changes', async () => {
		const cloud = await startCloud({ [UPSERT]: [refusal(400, 'BAD_REQUEST', 'Not this one')] })
		const file = await makeFile('plan.md', '# Plan')
		const uploader = makeUploader(cloud.origin)

		expect(await uploader.send(file)).toEqual({ status: 'refused', reason: 'Not this one' })
		expect(await uploader.send(file)).toEqual({ status: 'refused', reason: 'Not this one' })
		expect(cloud.bodiesOf(UPSERT)).toHaveLength(1)
		await appendFile(file.path, '\nMore')
		expect(await uploader.send(file)).toMatchObject({ status: 'saved' })
	})

	it.each([
		['plan.md', MAX_ARTIFACT_TEXT_BYTES + 1],
		['shot.png', 0],
	])('is refused without being read when the server could not take it: %s', async (name, size) => {
		const cloud = await startCloud()
		const file = await makeFile(name, '')
		await truncate(file.path, size) // sparse: the size, without the disk space
		const { reads, findSaved } = watchReads()

		expect(await makeUploader(cloud.origin, { findSaved }).send(file)).toMatchObject({ status: 'refused' })
		expect(reads).toEqual([])
		expect(cloud.requests).toEqual([])
	})
})

describe('a file that changes while it is being sent', () => {
	it('is reported as stale', async () => {
		const cloud = await startCloud()
		const file = await makeFile('plan.md', 'first')
		cloud.whenRequested(() => writeFile(file.path, 'second version'))

		expect(await makeUploader(cloud.origin).send(file)).toMatchObject({ status: 'saved', isStale: true })
	})

	it('never reaches file storage as bytes that differ from the recorded hash', async () => {
		const cloud = await startCloud()
		const file = await makeFile('shot.png', 'first')
		let changes = 0
		cloud.whenRequested((path) => {
			if (path === CREATE_UPLOAD && ++changes === 1) return writeFile(file.path, 'second version')
		})
		const uploader = makeUploader(cloud.origin)

		expect(await uploader.send(file)).toMatchObject({ status: 'failed' })
		expect(await uploader.send(file)).toMatchObject({ status: 'saved', isStale: false })
		expect(cloud.bodiesOf('/storage')).toEqual(['second version'])
	})
})

describe('a file the uploader cannot read', () => {
	it.skipIf(process.getuid?.() === 0)('fails without another try, so the next send tries again', async () => {
		const cloud = await startCloud()
		const file = await makeFile('shot.png', 'image')
		await chmod(file.path, 0o000)
		const uploader = makeUploader(cloud.origin, { backoff: { initialBackoffMs: 60_000, maxBackoffMs: 60_000 } })

		expect(await uploader.send(file)).toMatchObject({ status: 'failed', reason: expect.stringContaining('EACCES') })
		expect(cloud.requests).toEqual([])
		await chmod(file.path, 0o644)
		expect(await uploader.send(file)).toMatchObject({ status: 'saved' })
	})
})

describe('a link', () => {
	it('is refused, and what it points to is not sent', async () => {
		const cloud = await startCloud()
		const secret = await makeFile('secret.md', '# Not a task file')
		const file = await makeFile('plan.md', '')
		await rm(file.path)
		await symlink(secret.path, file.path)

		expect(await makeUploader(cloud.origin, refuseOneFile).send(file)).toMatchObject({ status: 'refused' })
		expect(cloud.requests).toEqual([])
	})

	it.each(['plan.md', 'shot.png'])('swapped in after the uploader checked the file is not read: %s', async (name) => {
		const cloud = await startCloud()
		const secret = await makeFile('secret.md', 'not a task file')
		const file = await makeFile(name, 'the task file')
		afterLstat.set(file.path, async () => {
			await rm(file.path)
			await symlink(secret.path, file.path)
		})
		const { reads, findSaved } = watchReads()

		expect(await makeUploader(cloud.origin, { findSaved, ...refuseOneFile }).send(file)).toMatchObject({
			status: 'refused',
		})
		expect(afterLstat.size).toBe(0) // the swap happened
		expect(reads).toEqual([])
		expect(cloud.requests).toEqual([])
	})

	it.each(['keys/id_rsa.md', 'keys/id_rsa'])(
		'to a folder outside the task refuses the files in it: %s',
		async (name) => {
			const cloud = await startCloud()
			const secret = await makeFile(name.split('/')[1] ?? '', 'not a task file')
			const folder = await mkdtemp(join(tmpdir(), 'uploader-task-'))
			onTestFinished(() => rm(folder, { recursive: true, force: true }))
			await symlink(dirname(secret.path), join(folder, 'keys'), 'dir')
			const { reads, findSaved } = watchReads()

			const file = { name, path: join(folder, ...name.split('/')) }
			expect(await makeUploader(cloud.origin, { findSaved }).send(file)).toMatchObject({ status: 'refused' })
			expect(reads).toEqual([])
			expect(cloud.requests).toEqual([])
		},
	)

	it('that is the task folder itself is followed', async () => {
		const cloud = await startCloud()
		const stored = await makeFile('notes/plan.md', '')
		const folder = await mkdtemp(join(tmpdir(), 'uploader-repo-'))
		onTestFinished(() => rm(folder, { recursive: true, force: true }))
		await symlink(dirname(dirname(stored.path)), join(folder, 'task'), 'dir')

		const file = { name: 'notes/plan.md', path: join(folder, 'task', 'notes', 'plan.md') }
		expect(await makeUploader(cloud.origin).send(file)).toMatchObject({ status: 'saved' })
	})
})

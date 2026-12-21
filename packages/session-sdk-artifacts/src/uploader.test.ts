import { appendFile, chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { buffer } from 'node:stream/consumers'

import { classifyRpcError, isRetry, rpcCall } from '@humanlayer/session-sdk-base'
import { describe, expect, it, onTestFinished, vi } from 'vitest'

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

const UPSERT = '/rpc/daemon/v1/artifacts/upsert'

/** The API and file storage in one server. */
async function startCloud() {
	const requests: Array<{ path: string; body: Buffer }> = []
	const server = createServer(async (request, response) => {
		const path = request.url ?? ''
		requests.push({ path, body: await buffer(request) })
		response.writeHead(200).end(JSON.stringify({ artifactId: 'artifact-1', uploadUrl: `${origin}/storage` }))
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

function makeUploader(origin: string, overrides: Partial<UploaderHost> = {}) {
	const saved = new Map<string, string>()
	const call = <T>(path: string, body: unknown) => rpcCall<T>({ api: origin, plane: 'daemon', path, body })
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

	it.skipIf(process.getuid?.() === 0)('that cannot be read fails without another try', async () => {
		const cloud = await startCloud()
		const file = await makeFile('shot.png', 'image')
		await chmod(file.path, 0o000)
		const uploader = makeUploader(cloud.origin, { backoff: { initialBackoffMs: 60_000, maxBackoffMs: 60_000 } })

		expect(await uploader.send(file)).toMatchObject({ status: 'failed', reason: expect.stringContaining('EACCES') })
		expect(cloud.requests).toEqual([])
	})
})

describe('a link', () => {
	it('swapped in after the uploader checked the file is refused, and what it points to is not read', async () => {
		const cloud = await startCloud()
		const secret = await makeFile('secret.md', 'not a task file')
		const file = await makeFile('plan.md', 'the task file')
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

	it('to a folder outside the task refuses the files in it', async () => {
		const cloud = await startCloud()
		const secret = await makeFile('id_rsa', 'not a task file')
		const folder = await mkdtemp(join(tmpdir(), 'uploader-task-'))
		onTestFinished(() => rm(folder, { recursive: true, force: true }))
		await symlink(dirname(secret.path), join(folder, 'keys'), 'dir')
		const { reads, findSaved } = watchReads()

		const file = { name: 'keys/id_rsa', path: join(folder, 'keys', 'id_rsa') }
		expect(await makeUploader(cloud.origin, { findSaved }).send(file)).toMatchObject({ status: 'refused' })
		expect(reads).toEqual([])
		expect(cloud.requests).toEqual([])
	})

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

import { appendFile, chmod, mkdir, mkdtemp, rm, stat, symlink, truncate, utimes, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { buffer } from 'node:stream/consumers'

import { classifyRpcError, isRetry, rpcCall } from '@humanlayer/session-sdk-base'
import { describe, expect, it, onTestFinished } from 'vitest'

import { MAX_ARTIFACT_TEXT_BYTES } from './rules.ts'
import { ArtifactUploader, type UploaderHost } from './uploader.ts'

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
		textsOf: (path: string) =>
			requests.filter((r) => r.path === path).map((r) => JSON.parse(r.body.toString()).content as string),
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

describe('a text file', () => {
	it('is sent once, until its content changes', async () => {
		const cloud = await startCloud()
		const file = await makeFile('plan.md', '---\ntype: plan\n---\n# Plan')
		const uploader = makeUploader(cloud.origin)

		expect(await uploader.send(file)).toEqual({ status: 'saved', artifactId: 'artifact-1', isStale: false })
		expect(await uploader.send(file)).toEqual({ status: 'unchanged', artifactId: 'artifact-1', isStale: false })
		await appendFile(file.path, '\nMore')
		expect(await uploader.send(file)).toMatchObject({ status: 'saved' })

		const [first, second, ...rest] = cloud.bodiesOf(UPSERT).map((body) => JSON.parse(body))
		expect(first).toEqual({
			taskId: 'task-1',
			sessionId: 'session-1',
			fileName: 'plan.md',
			content: '---\ntype: plan\n---\n# Plan',
			frontmatter: { type: 'plan' },
			operationType: 'Write',
			operationContents: { file_path: file.path },
		})
		expect(second.content).toContain('More')
		expect(rest).toEqual([])
	})

	it('is sent for a tool call even when unchanged, with the tool input but not its file body', async () => {
		const cloud = await startCloud()
		const file = await makeFile('plan.md', '# Plan')
		const uploader = makeUploader(cloud.origin)
		await uploader.send(file)

		const contents = { file_path: file.path, content: '# Plan', description: 'the plan' }
		expect(await uploader.send(file, { type: 'Edit', contents })).toMatchObject({ status: 'saved' })

		const { operationType, operationContents } = JSON.parse(cloud.bodiesOf(UPSERT)[1] ?? '')
		expect(operationType).toBe('Edit')
		expect(operationContents).toEqual({ file_path: file.path, description: 'the plan' })
	})
})

describe('an old copy of a file that moved', () => {
	it.each([
		['plan.md', UPSERT],
		['shot.png', CREATE_UPLOAD],
	])('is not reported as saved, nor sent again: %s', async (name, route) => {
		const cloud = await startCloud()
		const answer = { artifactId: 'artifact-1', uploadUrl: `${cloud.origin}/storage`, isStaleCopy: true }
		cloud.answerWith(route, { status: 200, body: JSON.stringify(answer) })
		const file = await makeFile(name, 'old')
		const uploader = makeUploader(cloud.origin)
		expect(await uploader.send(file)).toEqual({
			status: 'refused',
			reason: 'it is an old copy of a file that moved to another path',
		})
		expect(await uploader.send(file)).toMatchObject({ status: 'unchanged' })
		expect(cloud.requests.map(({ path }) => path)).toEqual([route])
	})
})

describe('a binary file', () => {
	it('goes to file storage, and a refused transfer gets a new URL', async () => {
		const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47])
		const cloud = await startCloud({
			'/storage': [{ status: 403, body: '<Error><Code>RequestTimeTooSkewed</Code></Error>' }],
		})
		const file = await makeFile('shot.png', bytes)

		expect(await makeUploader(cloud.origin).send(file)).toMatchObject({ status: 'saved', artifactId: 'artifact-1' })

		expect(cloud.bodiesOf(CREATE_UPLOAD)).toHaveLength(2)
		expect(JSON.parse(cloud.bodiesOf(CREATE_UPLOAD)[0] ?? '')).toMatchObject({
			fileName: 'shot.png',
			contentType: 'image/png',
			fileSizeBytes: 4,
		})
		expect(cloud.bodiesOf('/storage')).toEqual([bytes.toString(), bytes.toString()])
	})

	it("reports storage's reason, without the credentials in its answer", async () => {
		const body = '<Error><Code>InvalidToken</Code><Message>Bad token.</Message><Token-0>secret</Token-0></Error>'
		const cloud = await startCloud({ '/storage': Array.from({ length: 5 }, () => ({ status: 400, body })) })

		expect(await makeUploader(cloud.origin).send(await makeFile('shot.png', 'image'))).toEqual({
			status: 'failed',
			reason: 'File storage refused the upload: HTTP 400 InvalidToken (Bad token.)',
		})
	})
})

describe('a binary file, when the server can save it after the upload', () => {
	const signed = (origin: string) => ({
		status: 200,
		body: JSON.stringify({ uploadUrl: origin + '/storage', headers: { 'x-amz-checksum-sha256': 'signed' } }),
	})
	const saveAfterUpload = (origin: string) => {
		const call = callTo(origin)
		return {
			saveAfterUpload: () => ({
				requestUpload: (body) => call('artifacts/requestUpload', body),
				saveUpload: (body) => call('artifacts/saveUpload', body),
			}),
		} satisfies Partial<UploaderHost>
	}
	const start = async (script: Record<string, Answer[]> = {}) => {
		const cloud = await startCloud(script)
		script[REQUEST_UPLOAD] ??= Array.from({ length: 5 }, () => signed(cloud.origin))
		const rowsSavedFirst: string[] = []
		const uploader = makeUploader(cloud.origin, {
			...refuseOneFile,
			...saveAfterUpload(cloud.origin),
			save: (_file, _version, upload) => upload(async (artifactId) => void rowsSavedFirst.push(artifactId)),
		})
		return { cloud, uploader, rowsSavedFirst, pathsOf: () => cloud.requests.map((request) => request.path) }
	}

	it('is saved once storage has the bytes, which it checks against the hash', async () => {
		const { cloud, uploader, rowsSavedFirst, pathsOf } = await start()
		expect(await uploader.send(await makeFile('shot.png', 'image'))).toEqual({
			status: 'saved',
			artifactId: 'artifact-1',
			isStale: false,
		})

		expect(pathsOf()).toEqual([REQUEST_UPLOAD, '/storage', SAVE_UPLOAD])
		expect(cloud.requests[1]).toMatchObject({ body: Buffer.from('image'), checksum: 'signed' })
		expect(cloud.bodiesOf(SAVE_UPLOAD)).toEqual(cloud.bodiesOf(REQUEST_UPLOAD))
		expect(rowsSavedFirst).toEqual([])
	})

	it('is not saved when storage refuses the bytes', async () => {
		const { uploader, pathsOf } = await start({ '/storage': Array.from({ length: 5 }, () => ({ status: 403 })) })
		expect(await uploader.send(await makeFile('shot.png', 'image'))).toMatchObject({ status: 'failed' })
		expect(new Set(pathsOf())).toEqual(new Set([REQUEST_UPLOAD, '/storage']))
	})

	it.each([REQUEST_UPLOAD, SAVE_UPLOAD])('goes the older way to a server without %s', async (route) => {
		const { uploader, rowsSavedFirst, pathsOf } = await start({
			[route]: [refusal(404, 'NOT_FOUND', 'Not found')],
		})
		expect(await uploader.send(await makeFile('shot.png', 'image'))).toMatchObject({ status: 'saved' })
		expect(pathsOf().slice(-2)).toEqual([CREATE_UPLOAD, '/storage'])
		expect(rowsSavedFirst).toEqual(['artifact-1'])
	})

	it('reports why the server refused it, and does not try the older way', async () => {
		const { uploader, pathsOf } = await start({ [REQUEST_UPLOAD]: [refusal(400, 'BAD_REQUEST', 'Too large')] })
		expect(await uploader.send(await makeFile('shot.png', 'image'))).toEqual({
			status: 'refused',
			reason: 'Too large',
		})
		expect(pathsOf()).toEqual([REQUEST_UPLOAD])
	})
})

describe('a failing server', () => {
	it('is tried again until it answers', async () => {
		const cloud = await startCloud({ [UPSERT]: [{ status: 503 }, { status: 500 }] })

		expect(await makeUploader(cloud.origin).send(await makeFile('plan.md', '# Plan'))).toMatchObject({
			status: 'saved',
		})
		expect(cloud.bodiesOf(UPSERT)).toHaveLength(3)
	})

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
		const refused = { status: 'refused', reason: 'Not this one' }

		expect([await uploader.send(file), await uploader.send(file)]).toEqual([refused, refused])
		expect(cloud.bodiesOf(UPSERT)).toHaveLength(1)

		await appendFile(file.path, '\nMore')
		expect(await uploader.send(file)).toMatchObject({ status: 'saved' })
	})

	it('is sent again after an overwrite that keeps its size and time, as with cp -p', async () => {
		const cloud = await startCloud({ [UPSERT]: [refusal(400, 'BAD_REQUEST', 'Not this one')] })
		const file = await makeFile('plan.md', '# Plan')
		const uploader = makeUploader(cloud.origin)
		const time = 1_700_000_000 // whole seconds, which utimes sets back exactly
		await utimes(file.path, time, time)
		expect(await uploader.send(file)).toMatchObject({ status: 'refused' })
		const before = await stat(file.path)

		await writeFile(file.path, '# Plot')
		await utimes(file.path, time, time)
		const after = await stat(file.path)
		expect([after.ino, after.size, after.mtimeMs]).toEqual([before.ino, before.size, before.mtimeMs])
		expect(await uploader.send(file)).toMatchObject({ status: 'saved' })
	})

	it.each([
		['notes.md', Buffer.alloc(10 * 1024 * 1024 + 1, 'a'), 'over 10 MiB, the limit for text files'],
		['shot.png', '', 'the file is empty'],
	])('never reaches the server when the server could not take %s', async (name, content, reason) => {
		const cloud = await startCloud()

		expect(await makeUploader(cloud.origin).send(await makeFile(name, content))).toEqual({
			status: 'refused',
			reason,
		})
		expect([...cloud.bodiesOf(UPSERT), ...cloud.bodiesOf(CREATE_UPLOAD)]).toEqual([])
	})

	it.each([
		refusal(402, 'BILLING_REQUIRED', 'Over the plan limit'),
		refusal(403, 'FORBIDDEN', 'Edit permission required'),
	])('with HTTP $status does not stop the next file, for a host that says so', async (answer) => {
		const cloud = await startCloud({ [UPSERT]: [answer] })
		const uploader = makeUploader(cloud.origin, refuseOneFile)

		const results = await Promise.all([
			uploader.send(await makeFile('one.md', '# One')),
			uploader.send(await makeFile('two.md', '# Two')),
		])

		expect(results).toMatchObject([{ status: 'refused' }, { status: 'saved' }])
	})

	it('stops every upload by default, and no send is left without an answer', async () => {
		const cloud = await startCloud({ [UPSERT]: [refusal(403, 'FORBIDDEN', 'Edit permission required')] })
		const stops: string[] = []
		const uploader = makeUploader(cloud.origin, { onStop: (reason) => stops.push(reason) })

		const failed = { status: 'failed', reason: 'Edit permission required' }
		const results = await Promise.all([
			uploader.send(await makeFile('one.md', '# One')),
			uploader.send(await makeFile('two.md', '# Two')),
		])

		expect(results).toEqual([failed, failed])
		expect(stops).toEqual(['Edit permission required'])
		expect(await uploader.send(await makeFile('three.md', '# Three'))).toEqual(failed)
	})
})

describe('a file that changes while it is being sent', () => {
	it('is reported as stale, and the next send has the new text', async () => {
		const cloud = await startCloud()
		const file = await makeFile('plan.md', 'first')
		const uploader = makeUploader(cloud.origin)
		cloud.whenRequested(() => writeFile(file.path, 'second version'))

		expect(await uploader.send(file)).toMatchObject({ status: 'saved', isStale: true })
		cloud.whenRequested(() => undefined)
		expect(await uploader.send(file)).toMatchObject({ status: 'saved', isStale: false })
		expect(cloud.textsOf(UPSERT)).toEqual(['first', 'second version'])
	})

	it('never reaches file storage as bytes that differ from the recorded hash', async () => {
		const cloud = await startCloud()
		const file = await makeFile('shot.png', 'first')
		let changes = 0
		cloud.whenRequested((path) => {
			if (path === CREATE_UPLOAD && ++changes === 1) return writeFile(file.path, 'second version')
		})
		const uploader = makeUploader(cloud.origin)

		expect(await uploader.send(file)).toEqual({
			status: 'failed',
			reason: 'the file changed while it was being sent',
		})
		expect(await uploader.send(file)).toMatchObject({ status: 'saved', isStale: false })
		expect(cloud.bodiesOf('/storage')).toEqual(['second version'])
	})

	it('fails at once when it keeps changing, and does not hold up the files after it', async () => {
		const cloud = await startCloud()
		const file = await makeFile('trace.bin', 'start')
		cloud.whenRequested((path) => (path === CREATE_UPLOAD ? appendFile(file.path, '+') : undefined))
		const uploader = makeUploader(cloud.origin, { backoff: { initialBackoffMs: 60_000, maxBackoffMs: 60_000 } })

		const changing = uploader.send(file)
		const next = uploader.send(await makeFile('plan.md', '# Plan'))
		expect(await changing).toEqual({ status: 'failed', reason: 'the file changed while it was being sent' })
		expect(await next).toMatchObject({ status: 'saved' })
		expect(cloud.requests.map(({ path }) => path)).toEqual([CREATE_UPLOAD, UPSERT])
	})

	it('sends the latest version on a retry', async () => {
		const cloud = await startCloud({ [UPSERT]: [{ status: 503 }] })
		const file = await makeFile('plan.md', 'first')
		cloud.whenRequested(() => writeFile(file.path, 'second version'))

		expect(await makeUploader(cloud.origin).send(file)).toMatchObject({ status: 'saved' })
		expect(cloud.textsOf(UPSERT)).toEqual(['first', 'second version'])
	})
})

describe('a file the uploader refuses before reading it', () => {
	/** A sparse file: its size, without the disk space. */
	const makeSizedFile = async (name: string, size: number) => {
		const file = await makeFile(name, '')
		await truncate(file.path, size)
		return file
	}

	it('refuses a text file over the text limit without reading it', async () => {
		const cloud = await startCloud()
		const { reads, findSaved } = watchReads()
		const file = await makeSizedFile('plan.md', MAX_ARTIFACT_TEXT_BYTES + 1)

		expect(await makeUploader(cloud.origin, { findSaved }).send(file)).toEqual({
			status: 'refused',
			reason: 'over 10 MiB, the limit for text files',
		})
		expect(reads).toEqual([])
		expect(cloud.requests).toEqual([])
	})

	it('refuses an empty binary file without reading it', async () => {
		const cloud = await startCloud()
		const { reads, findSaved } = watchReads()

		expect(await makeUploader(cloud.origin, { findSaved }).send(await makeFile('shot.png', ''))).toEqual({
			status: 'refused',
			reason: 'the file is empty',
		})
		expect(reads).toEqual([])
	})

	it('refuses a binary file too large to read before the server saves a row for it', async () => {
		const cloud = await startCloud()
		const file = await makeSizedFile('huge.bin', 2 ** 31)
		const findSaved: UploaderHost['findSaved'] = async () => undefined

		expect(await makeUploader(cloud.origin, { findSaved, ...refuseOneFile }).send(file)).toEqual({
			status: 'refused',
			reason: 'over 2 GiB, the most a host can upload',
		})
		expect(cloud.requests).toEqual([])
	}, 120_000)

	it('refuses a link, and does not send what it points to', async () => {
		const cloud = await startCloud()
		const secret = await makeFile('secret.md', '# Not a task file')
		const file = await makeFile('plan.md', '')
		await rm(file.path)
		await symlink(secret.path, file.path)

		expect(await makeUploader(cloud.origin, refuseOneFile).send(file)).toEqual({
			status: 'refused',
			reason: 'it is a link, and links are not followed',
		})
		expect(cloud.requests).toEqual([])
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

describe('a file in a folder that a link leads to', () => {
	it.each(['keys/id_rsa.md', 'keys/id_rsa'])('is refused, and not read through the link: %s', async (name) => {
		const cloud = await startCloud()
		const secret = await makeFile(name.split('/')[1] ?? '', 'not a task file')
		const folder = await mkdtemp(join(tmpdir(), 'uploader-task-'))
		onTestFinished(() => rm(folder, { recursive: true, force: true }))
		await symlink(dirname(secret.path), join(folder, 'keys'), 'dir')
		const { reads, findSaved } = watchReads()

		expect(
			await makeUploader(cloud.origin, { findSaved }).send({ name, path: join(folder, ...name.split('/')) }),
		).toEqual({ status: 'refused', reason: 'it is reached through a link, and links are not followed' })
		expect(reads).toEqual([])
		expect(cloud.requests).toEqual([])
	})

	it('is sent when the link is the task folder itself', async () => {
		const cloud = await startCloud()
		const stored = await makeFile('notes/plan.md', '')
		const store = dirname(dirname(stored.path))
		const folder = await mkdtemp(join(tmpdir(), 'uploader-repo-'))
		onTestFinished(() => rm(folder, { recursive: true, force: true }))
		await symlink(store, join(folder, 'task'), 'dir')

		const file = { name: 'notes/plan.md', path: join(folder, 'task', 'notes', 'plan.md') }
		expect(await makeUploader(cloud.origin).send(file)).toMatchObject({ status: 'saved' })
	})
})

describe('the queue', () => {
	const sendOneSlowly = async (overrides: Partial<UploaderHost>) => {
		const cloud = await startCloud()
		const finished: string[] = []
		let release = () => {}
		const blocked = new Promise<void>((resolve) => (release = resolve))
		cloud.whenRequested((path) => (path === CREATE_UPLOAD ? blocked : undefined))
		const uploader = makeUploader(cloud.origin, overrides)
		const slow = uploader.send(await makeFile('slow.png', 'image')).then(() => finished.push('slow.png'))
		const quick = uploader.send(await makeFile('quick.md', '# Quick')).then(() => finished.push('quick.md'))
		return { slow, quick, finished, release }
	}

	it('sends files in order', async () => {
		const { slow, quick, finished, release } = await sendOneSlowly({})
		release()
		await Promise.all([slow, quick])
		expect(finished).toEqual(['slow.png', 'quick.md'])
	})

	it('does not let a slow file hold up the others when the host sends in parallel', async () => {
		const { slow, quick, finished, release } = await sendOneSlowly({ inParallel: true })
		await quick
		expect(finished).toEqual(['quick.md'])
		release()
		await slow
	})

	it('reports a file that is gone', async () => {
		const cloud = await startCloud()
		const file = await makeFile('plan.md', '# Plan')
		await rm(file.path)
		expect(await makeUploader(cloud.origin).send(file)).toEqual({ status: 'missing' })
	})
})

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { HookInput } from '@anthropic-ai/claude-agent-sdk'
import { hash } from 'ohash'
import { afterAll, describe, expect, test, vi } from 'vitest'

import type { ISyncManager } from '@/lib/sync-service'

import { createArtifactBashSyncHook } from '../../../../../src/agents/claudecode/hooks/artifact-bash-sync-hook'
import { createUniqueTempDir } from '../../../../helpers/concurrency'
import { createFolderSyncManager, refusedByApi } from '../../../../helpers/folder-sync-manager'

// Shell scans also look in the task's storage folder, which is under homedir(). Keep them out of the real one.
const testHome = vi.hoisted(async () => {
	const { mkdtemp } = await import('node:fs/promises')
	const { tmpdir } = await vi.importActual<typeof import('node:os')>('node:os')
	const { join } = await import('node:path')
	return mkdtemp(join(tmpdir(), 'artifact-hooks-home-'))
})
vi.mock('node:os', async (importOriginal) => {
	const os = await importOriginal<typeof import('node:os')>()
	const home = await testHome
	return { ...os, default: { ...os, homedir: () => home }, homedir: () => home }
})
afterAll(async () => rm(await testHome, { recursive: true, force: true }))

const MOCK_CLOUD_ORIGIN = 'https://test.codelayer.cloud'
const sessionId = 'test-session-id'
const taskId = 'task-uuid'
const taskSlug = 'test-task'
const signal = new AbortController().signal

const bashInput = {
	hook_event_name: 'PostToolUse',
	session_id: 'test-session',
	cwd: '/test/cwd',
	tool_name: 'Bash',
	tool_input: { command: 'cp /tmp/shot.png .humanlayer/tasks/test-task/shot.png' },
} as HookInput

async function withTaskDir<T>(fn: (ctx: { taskDir: string; cwd: string }) => Promise<T>): Promise<T> {
	const cwd = await createUniqueTempDir('artifact-bash-sync-hook-test')
	const taskDir = join(cwd, 'rpi', 'tasks', taskSlug)
	await mkdir(taskDir, { recursive: true })
	try {
		return await fn({ taskDir, cwd })
	} finally {
		await rm(cwd, { recursive: true, force: true })
	}
}

function createHook(manager: ISyncManager, cwd: string) {
	return createArtifactBashSyncHook(manager, sessionId, cwd, taskId, taskSlug, {
		getArtifactCloudUrl: (artifactId) => `${MOCK_CLOUD_ORIGIN}/artifacts/${artifactId}`,
	})
}

describe('createArtifactBashSyncHook', () => {
	test('ignores events other than PostToolUse', async () => {
		await withTaskDir(async ({ taskDir, cwd }) => {
			await writeFile(join(taskDir, 'shot.png'), Buffer.from([1, 2, 3]))
			const { manager, uploads } = createFolderSyncManager({ folder: taskDir })
			const hook = createHook(manager, cwd)

			const result = await hook({ ...bashInput, hook_event_name: 'PreToolUse' } as HookInput, undefined, {
				signal,
			})

			expect(result).toEqual({ continue: true })
			expect(uploads).toHaveLength(0)
		})
	})

	test('uploads files that appeared in the task directory and reports their cloud URLs', async () => {
		await withTaskDir(async ({ taskDir, cwd }) => {
			await writeFile(join(taskDir, 'shot.png'), Buffer.from([1, 2, 3]))
			await writeFile(join(taskDir, 'notes.md'), '# notes')
			const { manager, uploads, upserts } = createFolderSyncManager({ folder: taskDir })
			const hook = createHook(manager, cwd)

			const result = await hook(bashInput, undefined, { signal })

			expect(uploads).toEqual([
				{
					taskId,
					fileName: 'shot.png',
					contentType: 'image/png',
					contentHash: expect.any(String),
					fileSizeBytes: 3,
				},
			])
			expect(upserts).toHaveLength(1)
			expect(upserts[0]).toMatchObject({ fileName: 'notes.md', content: '# notes', operationType: 'Write' })
			expect(result).toEqual({
				continue: true,
				hookSpecificOutput: {
					hookEventName: 'PostToolUse',
					additionalContext: expect.stringContaining(`shot.png: ${MOCK_CLOUD_ORIGIN}/artifacts/binary-1`),
				},
			})
		})
	})

	test('skips files whose content the cloud already has and syncs the ones that differ', async () => {
		await withTaskDir(async ({ taskDir, cwd }) => {
			const sameBytes = Buffer.from([9, 9, 9])
			const sameHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', sameBytes)))
				.map((b) => b.toString(16).padStart(2, '0'))
				.join('')
			await writeFile(join(taskDir, 'same.png'), sameBytes)
			await writeFile(join(taskDir, 'plan.md'), 'new body')
			const { manager, uploads, upserts } = createFolderSyncManager({
				folder: taskDir,
				rows: [
					{ file_name: 'same.png', content_hash: sameHash, storage_type: 's3' },
					{ file_name: 'plan.md', content_hash: hash('old body') },
				],
			})
			const hook = createHook(manager, cwd)

			await hook(bashInput, undefined, { signal })

			expect(uploads).toHaveLength(0)
			expect(upserts).toHaveLength(1)
			expect(upserts[0]).toMatchObject({ fileName: 'plan.md', content: 'new body', operationType: 'Edit' })
		})
	})

	test('uploads a file again only after it changes', async () => {
		await withTaskDir(async ({ taskDir, cwd }) => {
			await writeFile(join(taskDir, 'shot.png'), Buffer.from([1]))
			const { manager, uploads } = createFolderSyncManager({ folder: taskDir })
			const hook = createHook(manager, cwd)

			await hook(bashInput, undefined, { signal })
			const second = await hook(bashInput, undefined, { signal })
			expect(second).toEqual({ continue: true })
			expect(uploads).toHaveLength(1)

			await writeFile(join(taskDir, 'shot.png'), Buffer.from([1, 2]))
			await hook(bashInput, undefined, { signal })
			expect(uploads).toHaveLength(2)
			expect(uploads[1]).toMatchObject({ fileName: 'shot.png', fileSizeBytes: 2 })
		})
	})

	test('skips a file that another hook of the session uploaded', async () => {
		await withTaskDir(async ({ taskDir, cwd }) => {
			const path = join(taskDir, 'notes.md')
			await writeFile(path, '# notes')
			const { manager, upserts } = createFolderSyncManager({ folder: taskDir })
			await manager.send({ name: 'notes.md', path }, { type: 'Write', contents: {} })

			const result = await createHook(manager, cwd)(bashInput, undefined, { signal })

			expect(result).toEqual({ continue: true })
			expect(upserts).toHaveLength(1)
		})
	})

	test('tells the agent once about a file that the cloud refuses, keeps it, and waits for a change', async () => {
		await withTaskDir(async ({ taskDir, cwd }) => {
			const path = join(taskDir, 'shot.png')
			await writeFile(path, 'screenshot')
			const { manager, uploads, cloud } = createFolderSyncManager({ folder: taskDir })
			cloud.refusal = refusedByApi('File size exceeds maximum of 200 MB')
			const hook = createHook(manager, cwd)

			const first = await hook(bashInput, undefined, { signal })
			cloud.refusal = undefined
			const second = await hook(bashInput, undefined, { signal })

			expect(first).toMatchObject({
				hookSpecificOutput: {
					additionalContext: expect.stringMatching(
						/- shot\.png: File size exceeds maximum of 200 MB\n.* until the file changes\./s,
					),
				},
			})
			expect(second).toEqual({ continue: true })
			expect(await readFile(path, 'utf8')).toBe('screenshot')
			expect(uploads).toEqual([])

			await writeFile(path, 'a smaller one')
			await hook(bashInput, undefined, { signal })
			expect(uploads).toMatchObject([{ fileName: 'shot.png' }])
		})
	})

	test('tries again after a network failure, and tells the agent only once', async () => {
		await withTaskDir(async ({ taskDir, cwd }) => {
			await writeFile(join(taskDir, 'shot.png'), 'screenshot')
			const { manager, uploads, cloud } = createFolderSyncManager({ folder: taskDir })
			cloud.refusal = new Error('fetch failed')
			const hook = createHook(manager, cwd)

			const first = await hook(bashInput, undefined, { signal })
			const second = await hook(bashInput, undefined, { signal })
			cloud.refusal = undefined
			await hook(bashInput, undefined, { signal })

			expect(first).toMatchObject({
				hookSpecificOutput: {
					additionalContext: expect.stringMatching(
						/- shot\.png: fetch failed\n.* after your next shell command\./s,
					),
				},
			})
			expect(second).toEqual({ continue: true })
			expect(uploads).toMatchObject([{ fileName: 'shot.png' }])
		})
	})

	test('ignores the trash directory and returns quietly when the task directory is empty', async () => {
		await withTaskDir(async ({ taskDir, cwd }) => {
			await mkdir(join(taskDir, '.trash'), { recursive: true })
			await writeFile(join(taskDir, '.trash', 'old.png'), Buffer.from([1]))
			const { manager, uploads } = createFolderSyncManager({ folder: taskDir })
			const hook = createHook(manager, cwd)

			const result = await hook(bashInput, undefined, { signal })

			expect(result).toEqual({ continue: true })
			expect(uploads).toHaveLength(0)
		})
	})

	test('sends files from nested folders, also from one named like the trash', async () => {
		await withTaskDir(async ({ taskDir, cwd }) => {
			await mkdir(join(taskDir, 'research', '.trash'), { recursive: true })
			await writeFile(join(taskDir, 'research', '.trash', 'notes.md'), '# notes')
			const { manager, upserts } = createFolderSyncManager({ folder: taskDir })

			await createHook(manager, cwd)(bashInput, undefined, { signal })

			expect(upserts).toMatchObject([{ fileName: 'research/.trash/notes.md' }])
		})
	})
})

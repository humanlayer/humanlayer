import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { CanUseTool, HookInput, HookJSONOutput } from '@anthropic-ai/claude-agent-sdk'
import { hash } from 'ohash'
import { afterAll, describe, expect, test, vi } from 'vitest'

import type { ArtifactData } from '@/collections/types'
import type { ISyncManager } from '@/lib/sync-service'
import { hashText } from '@/lib/task-folder/files'

import {
	createArtifactBashSyncHook,
	pauseWhileAsking,
} from '../../../../../src/agents/claudecode/hooks/artifact-bash-sync-hook'
import { createArtifactSyncHook } from '../../../../../src/agents/claudecode/hooks/artifact-sync-hook'
import { createUniqueTempDir } from '../../../../helpers/concurrency'
import { createFolderSyncManager, flushFolderSyncManagers, refusedByApi } from '../../../../helpers/folder-sync-manager'
import { createRecordingSyncManager } from '../../../../helpers/recording-sync-manager'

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
		await flushFolderSyncManagers()
		await rm(cwd, { recursive: true, force: true })
	}
}

function createHook(manager: ISyncManager, cwd: string) {
	return createArtifactBashSyncHook(manager, sessionId, cwd, taskId, taskSlug, {
		getArtifactCloudUrl: (artifactId) => `${MOCK_CLOUD_ORIGIN}/artifacts/${artifactId}`,
	})
}

describe('createArtifactBashSyncHook', () => {
	const event = (hook_event_name: HookInput['hook_event_name']) =>
		({ ...bashInput, hook_event_name, tool_use_id: 'toolu_1' }) as HookInput

	test.each(['PostToolUse', 'PostToolUseFailure'] as const)(
		'says when a command starts, and scans once it ended with %s',
		async (ending) => {
			await withTaskDir(async ({ taskDir, cwd }) => {
				await writeFile(join(taskDir, 'shot.png'), Buffer.from([1, 2, 3]))
				const manager = createRecordingSyncManager()
				const hook = createHook(manager, cwd)

				expect(await hook(event('PreToolUse'), 'toolu_1', { signal })).toEqual({ continue: true })
				expect(manager.heard).toEqual(['toolu_1 started'])

				expect(await hook(event(ending), 'toolu_1', { signal })).toMatchObject({
					hookSpecificOutput: {
						hookEventName: ending,
						additionalContext: expect.stringContaining('shot.png'),
					},
				})
				expect(manager.heard).toEqual(['toolu_1 started', 'toolu_1 ended', 'scan'])
			})
		},
	)

	test('hears of the end of a command when the session is being stopped, and of every command when it is done', async () => {
		await withTaskDir(async ({ cwd }) => {
			const manager = createRecordingSyncManager()
			const hook = createHook(manager, cwd)
			await hook(event('PostToolUseFailure'), 'toolu_1', { signal: AbortSignal.abort() })
			await hook(event('Stop'), undefined, { signal })
			expect(manager.heard).toEqual(['toolu_1 ended', 'all ended'])
		})
	})

	test.each([
		['allow', ['toolu_1 ended', 'asked', 'toolu_1 started']],
		['deny', ['toolu_1 ended', 'asked']],
	] as const)('a command does not run while the user decides whether to %s it', async (behavior, heard) => {
		const manager = createRecordingSyncManager()
		const ask = pauseWhileAsking(manager, async () => {
			manager.heard.push('asked')
			return behavior === 'allow' ? { behavior } : { behavior, message: 'no' }
		})
		const options = { signal, toolUseID: 'toolu_1' } as Parameters<CanUseTool>[2]
		expect(await ask('Bash', { command: 'ls' }, options)).toMatchObject({ behavior })
		expect(manager.heard).toEqual(heard)

		manager.heard.length = 0
		await ask('WebFetch', {}, options)
		expect(manager.heard).toEqual(['asked'])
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

	describe('with the hook after a Write tool', () => {
		const contextOf = (output: HookJSONOutput) =>
			(output as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext
		const writeHook = (manager: ISyncManager, cwd: string) => {
			const hook = createArtifactSyncHook(manager, sessionId, cwd, taskId, taskSlug, null, null, undefined)
			return async (path: string, content: string) => {
				const input = {
					...bashInput,
					tool_name: 'Write',
					tool_input: { file_path: path, content },
				} as HookInput
				return contextOf(await hook(input, undefined, { signal }))
			}
		}

		test('a refused file is reported once per version, also when a command follows', async () => {
			await withTaskDir(async ({ taskDir, cwd }) => {
				const path = join(taskDir, 'plan.md')
				await writeFile(path, 'a long plan')
				const { manager, cloud } = createFolderSyncManager({ folder: taskDir })
				cloud.refusal = refusedByApi('Content size (12MB) exceeds maximum of 10MB')
				const command = async () => contextOf(await createHook(manager, cwd)(bashInput, undefined, { signal }))

				expect(await writeHook(manager, cwd)(path, 'a long plan')).toContain('- plan.md: Content size (12MB)')
				expect(await command()).toBeUndefined()
				expect(await command()).toBeUndefined()

				await writeFile(path, 'a longer plan')
				expect(await command()).toContain('- plan.md: Content size (12MB)')
			})
		})

		test('the next note says once that a newer version from the cloud replaced an edit', async () => {
			await withTaskDir(async ({ taskDir, cwd }) => {
				const path = join(taskDir, 'plan.md')
				await writeFile(path, 'v1')
				const { manager, folder } = createFolderSyncManager({ folder: taskDir })
				const { artifactId } = (await manager.send({ name: 'plan.md', path })) as { artifactId: string }
				await writeFile(path, 'mine')
				await folder.applyRow({
					id: artifactId,
					file_name: 'plan.md',
					content: 'theirs',
					content_hash: hashText('theirs'),
					storage_type: 'postgres',
					is_deleted: false,
				} as ArtifactData)

				const note = await writeHook(manager, cwd)(join(taskDir, 'other.md'), 'other')
				expect(note).toContain('- plan.md (your version is now .trash/plan.md)')
				const later = contextOf(await createHook(manager, cwd)(bashInput, undefined, { signal }))
				expect(later ?? '').not.toContain('plan.md')
				expect(await readFile(join(taskDir, '.trash', 'plan.md'), 'utf8')).toBe('mine')
			})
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

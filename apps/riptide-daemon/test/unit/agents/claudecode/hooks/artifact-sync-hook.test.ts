import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { HookInput } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, test, vi } from 'vitest'

import type { ISyncManager } from '@/lib/sync-service'

import { createArtifactSyncHook } from '../../../../../src/agents/claudecode/hooks/artifact-sync-hook'
import type { HookServices } from '../../../../../src/agents/claudecode/types'
import { createUniqueTempDir } from '../../../../helpers/concurrency'
import { createFolderSyncManager, flushFolderSyncManagers, refusedByApi } from '../../../../helpers/folder-sync-manager'
import { createRecordingSyncManager } from '../../../../helpers/recording-sync-manager'

const MOCK_CLOUD_ORIGIN = 'https://test.codelayer.cloud'
const sessionId = 'test-session-id'
const taskId = 'task-uuid'
const taskSlug = 'test-task'
const cwd = '/test/project'

function createHookInput(overrides: Partial<HookInput> = {}): HookInput {
	return {
		hook_event_name: 'PostToolUse',
		session_id: 'test-session',
		cwd: '/test/cwd',
		tool_input: {},
		...overrides,
	} as HookInput
}

function createNoopServices(): HookServices {
	return {
		orpc: {
			integrations: {
				github: { syncArtifactBacklink: vi.fn(() => Promise.resolve({ synced: true })) },
				jira: { createRemoteLink: vi.fn(() => Promise.resolve({ created: true })) },
				linear: { createAttachment: vi.fn(() => Promise.resolve({ created: true })) },
			},
		} as unknown as HookServices['orpc'],
	}
}

function createArtifactSyncHookForTest(
	manager: ISyncManager,
	sessionId: string,
	cwd: string,
	ticketId: string | null,
	ticketProvider: string | null,
	services: HookServices,
) {
	return createArtifactSyncHook(manager, sessionId, cwd, taskId, taskSlug, ticketId, ticketProvider, services, {
		getArtifactCloudUrl: (artifactId) => `${MOCK_CLOUD_ORIGIN}/artifacts/${artifactId}`,
	})
}

async function withArtifactSyncHookTest<T>(
	fn: (ctx: {
		testDir: string
		createHook: (manager: ISyncManager) => ReturnType<typeof createArtifactSyncHook>
	}) => Promise<T>,
): Promise<T> {
	const testDir = await createUniqueTempDir('artifact-sync-hook-test')
	await mkdir(join(testDir, 'rpi', 'tasks', taskSlug), { recursive: true })

	try {
		return await fn({
			testDir,
			createHook: (manager) =>
				createArtifactSyncHookForTest(manager, sessionId, testDir, null, null, createNoopServices()),
		})
	} finally {
		await flushFolderSyncManagers()
		await rm(testDir, { recursive: true, force: true })
	}
}

describe('createArtifactSyncHook', () => {
	describe('event filtering', () => {
		test('skips non-PostToolUse events', async () => {
			const manager = createRecordingSyncManager()
			const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())

			const result = await hook(createHookInput({ hook_event_name: 'PreToolUse' as any }), undefined, {
				signal: new AbortController().signal,
			})

			expect(result).toEqual({ continue: true })
			expect(manager.sent).toHaveLength(0)
		})
	})

	describe('path filtering', () => {
		test('skips when file_path is missing', async () => {
			const manager = createRecordingSyncManager()
			const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())

			const result = await hook(createHookInput({ tool_input: { content: 'test' } }), undefined, {
				signal: new AbortController().signal,
			})

			expect(result).toEqual({ continue: true })
			expect(manager.sent).toHaveLength(0)
		})

		test.each(['Write', 'Edit'])('does not upload a %s in a folder that another task shares', async (toolName) => {
			const folder = { name: 'design', sourceTaskId: 'source-task', sourcePath: 'tokens' }
			const manager = createRecordingSyncManager(undefined, folder)
			const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())

			const result = await hook(
				createHookInput({
					tool_name: toolName,
					tool_input: { file_path: `${cwd}/rpi/tasks/${taskSlug}/design/colors.txt`, content: 'red' },
				} as Partial<HookInput>),
				undefined,
				{ signal: new AbortController().signal },
			)

			expect(JSON.stringify(result)).toContain('design/colors.txt is in a shared folder, which is read-only here')
			expect(JSON.stringify(result)).toContain('design/ comes from tokens/ in the task source-task')
			expect(manager.sent).toHaveLength(0)
		})

		test('skips paths not in rpi/ directory', async () => {
			const manager = createRecordingSyncManager()
			const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())

			const result = await hook(
				createHookInput({ tool_input: { file_path: '/test/project/src/index.ts' } }),
				undefined,
				{ signal: new AbortController().signal },
			)

			expect(result).toEqual({ continue: true })
			expect(manager.sent).toHaveLength(0)
		})

		test('reports and skips a write in the task trash root', async () => {
			const manager = createRecordingSyncManager()
			const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())

			const result = await hook(
				createHookInput({
					tool_input: {
						file_path: `${cwd}/.humanlayer/tasks/${taskSlug}/.trash/plan.md`,
						content: '# Deleted plan',
					},
					tool_name: 'Write',
				} as any),
				undefined,
				{ signal: new AbortController().signal },
			)

			expect(result).toEqual({
				continue: true,
				hookSpecificOutput: {
					hookEventName: 'PostToolUse',
					additionalContext: expect.any(String),
				},
			})
			expect(manager.sent).toHaveLength(0)
		})
	})

	describe('Write tool handling', () => {
		test('sends the file with the tool input', async () => {
			const manager = createRecordingSyncManager()
			const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())
			const path = `${cwd}/rpi/tasks/${taskSlug}/test.md`
			const toolInput = { file_path: path, content: '# Test Content' }

			const result = await hook(
				createHookInput({ tool_input: toolInput, tool_name: 'Write' } as any),
				undefined,
				{ signal: new AbortController().signal },
			)

			expect(result).toEqual({
				continue: true,
				hookSpecificOutput: {
					hookEventName: 'PostToolUse',
					additionalContext: expect.any(String),
				},
			})
			expect(manager.sent).toEqual([{ name: 'test.md', path, operation: { type: 'Write', contents: toolInput } }])
		})

		test('skips Write when content is missing', async () => {
			const manager = createRecordingSyncManager()
			const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())

			const result = await hook(
				createHookInput({
					tool_input: { file_path: `${cwd}/rpi/tasks/${taskSlug}/test.md` },
					tool_name: 'Write',
				} as any),
				undefined,
				{ signal: new AbortController().signal },
			)

			expect(result).toEqual({ continue: true })
			expect(manager.sent).toHaveLength(0)
		})
	})

	test.each([
		['Edit', { old_string: 'old', new_string: 'new' }],
		['MultiEdit', { edits: [{ old_string: 'a', new_string: 'b' }] }],
	])('sends the file after %s', async (toolName, change) => {
		const manager = createRecordingSyncManager()
		const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())
		const path = `${cwd}/rpi/tasks/${taskSlug}/edited.md`
		const toolInput = { file_path: path, ...change }

		const result = await hook(createHookInput({ tool_input: toolInput, tool_name: toolName }), undefined, {
			signal: new AbortController().signal,
		})

		expect(result).toEqual({
			continue: true,
			hookSpecificOutput: {
				hookEventName: 'PostToolUse',
				additionalContext: expect.any(String),
			},
		})
		expect(manager.sent).toEqual([{ name: 'edited.md', path, operation: { type: toolName, contents: toolInput } }])
	})

	describe('fileName extraction', () => {
		test('preserves nested subpath from artifact path', async () => {
			const manager = createRecordingSyncManager()
			const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())

			await hook(
				createHookInput({
					tool_input: {
						file_path: `${cwd}/rpi/tasks/${taskSlug}/deep/nested/research.md`,
						content: 'content',
					},
					tool_name: 'Write',
				} as any),
				undefined,
				{ signal: new AbortController().signal },
			)

			expect(manager.sent).toHaveLength(1)
			expect(manager.sent[0]?.name).toBe('deep/nested/research.md')
		})

		test('preserves nested subpath from humanlayer task path', async () => {
			const manager = createRecordingSyncManager()
			const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())

			await hook(
				createHookInput({
					tool_input: {
						file_path: `${cwd}/.humanlayer/tasks/${taskSlug}/research/plan.md`,
						content: 'content',
					},
					tool_name: 'Write',
				} as any),
				undefined,
				{ signal: new AbortController().signal },
			)

			expect(manager.sent).toHaveLength(1)
			expect(manager.sent[0]?.name).toBe('research/plan.md')
		})
	})

	describe('error handling', () => {
		test.each(['Write', 'Edit'])('tells the agent about a rejected %s, and leaves the file alone', async (tool) => {
			await withArtifactSyncHookTest(async ({ testDir, createHook }) => {
				const folder = join(testDir, 'rpi', 'tasks', taskSlug)
				const filePath = join(folder, 'test.md')
				await writeFile(filePath, 'content')
				const { manager, cloud } = createFolderSyncManager({ folder })
				cloud.refusal = refusedByApi('Content size (12MB) exceeds maximum of 10MB')

				const result = await createHook(manager)(
					createHookInput({
						tool_input: { file_path: filePath, content: 'content' },
						tool_name: tool,
					} as any),
					undefined,
					{ signal: new AbortController().signal },
				)

				expect(result).toMatchObject({
					continue: true,
					hookSpecificOutput: {
						additionalContext: expect.stringContaining(
							'- test.md: Content size (12MB) exceeds maximum of 10MB',
						),
					},
				})
				expect(await readFile(filePath, 'utf8')).toBe('content')
			})
		})
	})

	describe('abort signal', () => {
		test('skips when signal is aborted', async () => {
			const manager = createRecordingSyncManager()
			const hook = createArtifactSyncHookForTest(manager, sessionId, cwd, null, null, createNoopServices())
			const abortController = new AbortController()
			abortController.abort()

			const result = await hook(
				createHookInput({
					tool_input: {
						file_path: `${cwd}/rpi/tasks/${taskSlug}/test.md`,
						content: 'content',
					},
					tool_name: 'Write',
				} as any),
				undefined,
				{ signal: abortController.signal },
			)

			expect(result).toEqual({ continue: true })
			expect(manager.sent).toHaveLength(0)
		})
	})
})

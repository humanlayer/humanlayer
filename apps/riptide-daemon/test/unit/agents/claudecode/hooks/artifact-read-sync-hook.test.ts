import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { HookInput } from '@anthropic-ai/claude-agent-sdk'
import { hash } from 'ohash'
import { describe, expect, test } from 'vitest'

import type { ISyncManager } from '@/lib/sync-service'

import { createArtifactReadSyncHook } from '../../../../../src/agents/claudecode/hooks/artifact-read-sync-hook'
import { createUniqueTempDir } from '../../../../helpers/concurrency'
import { createFolderSyncManager, flushFolderSyncManagers, refusedByApi } from '../../../../helpers/folder-sync-manager'
import { createRecordingSyncManager } from '../../../../helpers/recording-sync-manager'

const MOCK_CLOUD_ORIGIN = 'https://test.codelayer.cloud'
const sessionId = 'test-session-id'
const taskId = 'task-uuid'
const taskSlug = 'test-task'

const sha256 = (content: string) => createHash('sha256').update(content).digest('hex')

function createHookInput(overrides: Partial<HookInput> = {}): HookInput {
	return {
		hook_event_name: 'PostToolUse',
		session_id: 'test-session',
		cwd: '/test/cwd',
		tool_input: {},
		tool_name: 'Read',
		...overrides,
	} as HookInput
}

async function withArtifactReadHookTest<T>(
	fn: (ctx: {
		testDir: string
		createHook: (syncManager: ISyncManager) => ReturnType<typeof createArtifactReadSyncHook>
	}) => Promise<T>,
): Promise<T> {
	const testDir = await createUniqueTempDir('artifact-read-sync-hook-test')
	await mkdir(join(testDir, 'rpi', 'tasks', taskSlug), { recursive: true })

	try {
		return await fn({
			testDir,
			createHook: (syncManager) =>
				createArtifactReadSyncHook(syncManager, sessionId, testDir, taskId, taskSlug, {
					getArtifactCloudUrl: (artifactId) => `${MOCK_CLOUD_ORIGIN}/artifacts/${artifactId}`,
				}),
		})
	} finally {
		await flushFolderSyncManagers()
		await rm(testDir, { recursive: true, force: true })
	}
}

describe('createArtifactReadSyncHook', () => {
	describe('event filtering', () => {
		test('skips non-PostToolUse events', async () => {
			await withArtifactReadHookTest(async ({ createHook }) => {
				const manager = createRecordingSyncManager()
				const hook = createHook(manager)

				const result = await hook(createHookInput({ hook_event_name: 'PreToolUse' as any }), undefined, {
					signal: new AbortController().signal,
				})

				expect(result).toEqual({ continue: true })
				expect(manager.sent).toHaveLength(0)
			})
		})
	})

	describe('path filtering', () => {
		test('skips when file_path is missing', async () => {
			await withArtifactReadHookTest(async ({ createHook }) => {
				const manager = createRecordingSyncManager()
				const hook = createHook(manager)

				const result = await hook(createHookInput({ tool_input: {} }), undefined, {
					signal: new AbortController().signal,
				})

				expect(result).toEqual({ continue: true })
				expect(manager.sent).toHaveLength(0)
			})
		})

		test('skips paths not in rpi/ directory', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createRecordingSyncManager()
				const hook = createHook(manager)

				const result = await hook(
					createHookInput({ tool_input: { file_path: `${testDir}/src/index.ts` } }),
					undefined,
					{ signal: new AbortController().signal },
				)

				expect(result).toEqual({ continue: true })
				expect(manager.sent).toHaveLength(0)
			})
		})

		test('reports and skips a read from the task trash root', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createRecordingSyncManager()
				const trashDir = join(testDir, 'rpi', 'tasks', taskSlug, '.trash')
				const filePath = join(trashDir, 'plan.md')
				await mkdir(trashDir, { recursive: true })
				await writeFile(filePath, '# Deleted plan')

				const result = await createHook(manager)(
					createHookInput({ tool_input: { file_path: filePath } }),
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

		test('does not upload a file that another task shares, and says where it comes from', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const folder = { name: 'design', sourceTaskId: 'source-task', sourcePath: 'tokens' }
				const manager = createRecordingSyncManager(undefined, folder)
				const filePath = join(testDir, 'rpi', 'tasks', taskSlug, 'design', 'colors.txt')

				const result = await createHook(manager)(
					createHookInput({ tool_input: { file_path: filePath } }),
					undefined,
					{ signal: new AbortController().signal },
				)

				expect(JSON.stringify(result)).toContain('design/ comes from tokens/ in the task source-task')
				expect(manager.sent).toHaveLength(0)
			})
		})
	})

	describe('Read tool handling', () => {
		test.each([
			['data.json', '{"enabled":true}'],
			['events.jsonl', '{"event":1}\n{"event":2}\n'],
		])('converts an unchanged S3-backed %s artifact to text on read', async (fileName, content) => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const folder = join(testDir, 'rpi', 'tasks', taskSlug)
				await writeFile(join(folder, fileName), content)
				const { manager, upserts, uploads } = createFolderSyncManager({
					folder,
					rows: [{ file_name: fileName, content_hash: sha256(content), storage_type: 's3' }],
				})

				await createHook(manager)(
					createHookInput({ tool_input: { file_path: join(folder, fileName) } }),
					undefined,
					{ signal: new AbortController().signal },
				)

				expect(uploads).toHaveLength(0)
				expect(upserts).toMatchObject([{ fileName, content, operationType: 'Read' }])
			})
		})

		test('sends a file that the cloud does not have', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createRecordingSyncManager()
				const filePath = join(testDir, 'rpi', 'tasks', taskSlug, 'research.md')
				await writeFile(filePath, '# Research Content')
				const hook = createHook(manager)

				const result = await hook(
					createHookInput({
						tool_input: { file_path: filePath },
					}),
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
				expect(manager.sent).toEqual([
					{
						name: 'research.md',
						path: filePath,
						operation: { type: 'Read', contents: { file_path: filePath } },
					},
				])
			})
		})

		test('preserves nested subpath on read sync', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createRecordingSyncManager()
				const nestedDir = join(testDir, 'rpi', 'tasks', taskSlug, 'research')
				await mkdir(nestedDir, { recursive: true })
				const filePath = join(nestedDir, 'plan.md')
				await writeFile(filePath, '# Nested Plan')
				const hook = createHook(manager)

				await hook(createHookInput({ tool_input: { file_path: filePath } }), undefined, {
					signal: new AbortController().signal,
				})

				expect(manager.sent).toHaveLength(1)
				expect(manager.sent[0]?.name).toBe('research/plan.md')
			})
		})

		test('uploads nested binary artifact read via relative humanlayer task path', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const { manager, uploads } = createFolderSyncManager({ folder: join(testDir, 'unused') })
				const nestedDir = join(testDir, '.humanlayer', 'tasks', taskSlug, 'images')
				await mkdir(nestedDir, { recursive: true })
				await writeFile(join(nestedDir, 'chart.png'), new Uint8Array([0x89, 0x50, 0x4e, 0x47]))
				const hook = createHook(manager)

				const result = await hook(
					createHookInput({
						tool_input: { file_path: `.humanlayer/tasks/${taskSlug}/images/chart.png` },
					}),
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
				expect(uploads).toMatchObject([{ fileName: 'images/chart.png', contentType: 'image/png' }])
			})
		})
	})

	describe('content-hash deduplication', () => {
		const readFileWithRow = async (
			row: { file_name: string; content_hash: string },
			file: { name: string; content: string },
		) =>
			withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const folder = join(testDir, 'rpi', 'tasks', taskSlug)
				const { manager, upserts } = createFolderSyncManager({ folder, rows: [row] })
				await writeFile(join(folder, file.name), file.content)

				const result = await createHook(manager)(
					createHookInput({ tool_input: { file_path: join(folder, file.name) } }),
					undefined,
					{ signal: new AbortController().signal },
				)
				return { result, upserts }
			})

		test('skips the upload when the cloud has the same content, and still links to the artifact', async () => {
			const { result, upserts } = await readFileWithRow(
				{ file_name: 'synced.md', content_hash: hash('# Already Synced') },
				{ name: 'synced.md', content: '# Already Synced' },
			)

			expect(result).toMatchObject({
				hookSpecificOutput: {
					additionalContext: expect.stringContaining(`${MOCK_CLOUD_ORIGIN}/artifacts/existing-0`),
				},
			})
			expect(upserts).toHaveLength(0)
		})

		test('uploads a file that differs from the artifact', async () => {
			const { upserts } = await readFileWithRow(
				{ file_name: 'changed.md', content_hash: hash('# Old') },
				{ name: 'changed.md', content: '# Updated Content' },
			)

			expect(upserts).toMatchObject([
				{ fileName: 'changed.md', content: '# Updated Content', operationType: 'Read' },
			])
		})

		test('uploads a file the cloud has no artifact for', async () => {
			const { upserts } = await readFileWithRow(
				{ file_name: 'other-file.md', content_hash: hash('other') },
				{ name: 'new-file.md', content: '# New File' },
			)

			expect(upserts).toMatchObject([{ fileName: 'new-file.md' }])
		})

		test('uploads an unchanged design discussion, to ask whether its questions are answered', async () => {
			const content = '---\ntype: design-discussion\n---\n# Design'
			const { upserts } = await readFileWithRow(
				{ file_name: 'design.md', content_hash: hash(content) },
				{ name: 'design.md', content },
			)

			expect(upserts).toMatchObject([{ fileName: 'design.md' }])
		})

		test('does not upload an older copy of a design discussion over a newer version', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const folder = join(testDir, 'rpi', 'tasks', taskSlug)
				const content = '---\ntype: design-discussion\n---\n# Design'
				const { manager, upserts } = createFolderSyncManager({
					folder,
					rows: [{ file_name: 'design.md', content_hash: hash('a newer version') }],
				})
				const path = join(folder, 'design.md')
				await writeFile(path, content)
				await manager.send({ name: 'design.md', path }, { type: 'Write', contents: {} })

				await createHook(manager)(createHookInput({ tool_input: { file_path: path } }), undefined, {
					signal: new AbortController().signal,
				})

				expect(upserts).toHaveLength(1)
			})
		})
	})

	describe('error handling', () => {
		test('tells the agent about a rejected upload, and leaves the file alone', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const folder = join(testDir, 'rpi', 'tasks', taskSlug)
				const filePath = join(folder, 'test.md')
				await writeFile(filePath, '# Content')
				const { manager, cloud } = createFolderSyncManager({ folder })
				cloud.refusal = refusedByApi('Edit permission required')

				const result = await createHook(manager)(
					createHookInput({ tool_input: { file_path: filePath } }),
					undefined,
					{ signal: new AbortController().signal },
				)

				expect(result).toMatchObject({
					continue: true,
					hookSpecificOutput: {
						additionalContext: expect.stringContaining('- test.md: Edit permission required'),
					},
				})
				expect(await readFile(filePath, 'utf8')).toBe('# Content')
			})
		})

		test('returns continue: true when file does not exist on disk', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const { manager, upserts } = createFolderSyncManager({ folder: testDir })
				const hook = createHook(manager)

				const result = await hook(
					createHookInput({
						tool_input: { file_path: `${testDir}/rpi/tasks/nonexistent.md` },
					}),
					undefined,
					{ signal: new AbortController().signal },
				)

				expect(result).toEqual({ continue: true })
				expect(upserts).toHaveLength(0)
			})
		})
	})

	describe('abort signal', () => {
		test('skips when signal is aborted', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createRecordingSyncManager()
				const filePath = join(testDir, 'rpi', 'tasks', taskSlug, 'test.md')
				await writeFile(filePath, '# Content')
				const hook = createHook(manager)
				const abortController = new AbortController()
				abortController.abort()

				const result = await hook(createHookInput({ tool_input: { file_path: filePath } }), undefined, {
					signal: abortController.signal,
				})

				expect(result).toEqual({ continue: true })
				expect(manager.sent).toHaveLength(0)
			})
		})
	})
})

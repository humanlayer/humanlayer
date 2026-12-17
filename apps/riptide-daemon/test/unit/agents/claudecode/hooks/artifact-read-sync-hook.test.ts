import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { HookInput } from '@anthropic-ai/claude-agent-sdk'
import { hash } from 'ohash'
import { describe, expect, test } from 'vitest'

import type { ISyncManager } from '@/lib/sync-service'

import { createArtifactReadSyncHook } from '../../../../../src/agents/claudecode/hooks/artifact-read-sync-hook'
import { createUniqueTempDir } from '../../../../helpers/concurrency'
import { createFolderSyncManager, refusedByApi } from '../../../../helpers/folder-sync-manager'

const MOCK_CLOUD_ORIGIN = 'https://test.codelayer.cloud'
const sessionId = 'test-session-id'
const taskId = 'task-uuid'
const taskSlug = 'test-task'

const sha256 = (content: string) => createHash('sha256').update(content).digest('hex')

function createMockSyncManager(): ISyncManager & { calls: Array<Parameters<ISyncManager['upsertArtifact']>[0]> } {
	const calls: Array<Parameters<ISyncManager['upsertArtifact']>[0]> = []
	return {
		calls,
		upsertArtifact: async (input) => {
			calls.push(input)
			return { artifactId: 'mock-artifact-id' }
		},
		uploadS3Artifact: async () => ({ artifactId: 'mock-s3-artifact-id' }),
		findSaved: async () => undefined,
		getCollection: () => undefined,
	}
}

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
		await rm(testDir, { recursive: true, force: true })
	}
}

describe('createArtifactReadSyncHook', () => {
	describe('event filtering', () => {
		test('skips non-PostToolUse events', async () => {
			await withArtifactReadHookTest(async ({ createHook }) => {
				const manager = createMockSyncManager()
				const hook = createHook(manager)

				const result = await hook(createHookInput({ hook_event_name: 'PreToolUse' as any }), undefined, {
					signal: new AbortController().signal,
				})

				expect(result).toEqual({ continue: true })
				expect(manager.calls).toHaveLength(0)
			})
		})
	})

	describe('path filtering', () => {
		test('skips when file_path is missing', async () => {
			await withArtifactReadHookTest(async ({ createHook }) => {
				const manager = createMockSyncManager()
				const hook = createHook(manager)

				const result = await hook(createHookInput({ tool_input: {} }), undefined, {
					signal: new AbortController().signal,
				})

				expect(result).toEqual({ continue: true })
				expect(manager.calls).toHaveLength(0)
			})
		})

		test('skips paths not in rpi/ directory', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createMockSyncManager()
				const hook = createHook(manager)

				const result = await hook(
					createHookInput({ tool_input: { file_path: `${testDir}/src/index.ts` } }),
					undefined,
					{ signal: new AbortController().signal },
				)

				expect(result).toEqual({ continue: true })
				expect(manager.calls).toHaveLength(0)
			})
		})

		test('reports and skips a read from the task trash root', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createMockSyncManager()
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
				expect(manager.calls).toHaveLength(0)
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

		test.each([
			['first.json', '{\n  "first": true\n}\n'],
			['first.jsonl', '{"first":1}\n{"second":2}\n'],
		])('syncs a first read of %s through text upsert', async (fileName, content) => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createMockSyncManager()
				let uploadCalls = 0
				manager.uploadS3Artifact = async () => {
					uploadCalls += 1
					return { artifactId: 'mock-s3-artifact-id' }
				}
				const filePath = join(testDir, 'rpi', 'tasks', taskSlug, fileName)
				await writeFile(filePath, content)

				await createHook(manager)(createHookInput({ tool_input: { file_path: filePath } }), undefined, {
					signal: new AbortController().signal,
				})

				expect(uploadCalls).toBe(0)
				expect(manager.calls).toHaveLength(1)
				expect(manager.calls[0]).toMatchObject({ fileName, content, operationType: 'Read' })
			})
		})

		test('upserts when file is not in collection (first-time read)', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createMockSyncManager()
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
				expect(manager.calls).toHaveLength(1)
				expect(manager.calls[0]).toEqual({
					fileName: 'research.md',
					content: '# Research Content',
					frontmatter: {},
					operationType: 'Read',
					operationContents: { file_path: filePath },
				})
			})
		})

		test('preserves nested subpath on read sync', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createMockSyncManager()
				const nestedDir = join(testDir, 'rpi', 'tasks', taskSlug, 'research')
				await mkdir(nestedDir, { recursive: true })
				const filePath = join(nestedDir, 'plan.md')
				await writeFile(filePath, '# Nested Plan')
				const hook = createHook(manager)

				await hook(createHookInput({ tool_input: { file_path: filePath } }), undefined, {
					signal: new AbortController().signal,
				})

				expect(manager.calls).toHaveLength(1)
				expect(manager.calls[0]?.fileName).toBe('research/plan.md')
			})
		})

		test('uploads nested binary artifact read via relative humanlayer task path', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const s3Calls: Array<Parameters<ISyncManager['uploadS3Artifact']>[0]> = []
				const manager: ISyncManager = {
					upsertArtifact: async () => ({ artifactId: 'mock-artifact-id' }),
					uploadS3Artifact: async (input) => {
						s3Calls.push(input)
						return { artifactId: 'mock-s3-artifact-id' }
					},
					findSaved: async () => undefined,
					getCollection: () => undefined,
				}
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
				expect(s3Calls).toHaveLength(1)
				expect(s3Calls[0]?.fileName).toBe('images/chart.png')
				expect(s3Calls[0]?.contentType).toBe('image/png')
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
				await writeFile(join(folder, 'design.md'), content)
				await manager.upsertArtifact({
					fileName: 'design.md',
					content,
					operationType: 'Write',
					operationContents: {},
				})

				await createHook(manager)(
					createHookInput({ tool_input: { file_path: join(folder, 'design.md') } }),
					undefined,
					{ signal: new AbortController().signal },
				)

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
				const manager = createMockSyncManager()
				const hook = createHook(manager)

				const result = await hook(
					createHookInput({
						tool_input: { file_path: `${testDir}/rpi/tasks/nonexistent.md` },
					}),
					undefined,
					{ signal: new AbortController().signal },
				)

				expect(result).toEqual({ continue: true })
				expect(manager.calls).toHaveLength(0)
			})
		})
	})

	describe('abort signal', () => {
		test('skips when signal is aborted', async () => {
			await withArtifactReadHookTest(async ({ testDir, createHook }) => {
				const manager = createMockSyncManager()
				const filePath = join(testDir, 'rpi', 'tasks', taskSlug, 'test.md')
				await writeFile(filePath, '# Content')
				const hook = createHook(manager)
				const abortController = new AbortController()
				abortController.abort()

				const result = await hook(createHookInput({ tool_input: { file_path: filePath } }), undefined, {
					signal: abortController.signal,
				})

				expect(result).toEqual({ continue: true })
				expect(manager.calls).toHaveLength(0)
			})
		})
	})

	describe('frontmatter parsing', () => {
		test('parses YAML frontmatter from disk content and passes to upsertArtifact', async () => {
			await withArtifactReadHookTest(async ({ testDir }) => {
				const manager = createMockSyncManager()
				const hook = createArtifactReadSyncHook(manager, sessionId, testDir, taskId, taskSlug)
				const filePath = join(testDir, 'rpi', 'tasks', taskSlug, 'plan.md')
				await writeFile(filePath, '---\ntype: plan\nstatus: draft\n---\n# Plan')

				await hook(
					createHookInput({
						tool_input: { file_path: filePath },
						tool_name: 'Read',
					}),
					undefined,
					{ signal: new AbortController().signal },
				)

				expect(manager.calls).toHaveLength(1)
				expect(manager.calls[0]!.frontmatter).toEqual({ type: 'plan', status: 'draft' })
			})
		})
	})
})

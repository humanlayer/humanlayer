import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterAll, describe, expect, test, vi } from 'vitest'

import type { ArtifactData } from '@/collections/types'
import { hashText } from '@/lib/task-folder/files'

import type { HookServices } from '../../../../src/agents/claudecode/types'
import {
	createCodelayerArtifactReadSyncHook,
	createCodelayerArtifactSyncHook,
	createCodelayerCommandStartHook,
} from '../../../../src/agents/codelayer/hooks'
import { createUniqueTempDir } from '../../../helpers/concurrency'
import { createFolderSyncManager, flushFolderSyncManagers, refusedByApi } from '../../../helpers/folder-sync-manager'
import { createRecordingSyncManager } from '../../../helpers/recording-sync-manager'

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

const sessionId = 'test-session-id'
const taskSlug = 'core-1025-task'
type RecordingSyncManager = ReturnType<typeof createRecordingSyncManager>
type ArtifactSyncHook = ReturnType<typeof createCodelayerArtifactSyncHook>
type TestToolOutput =
	| string
	| { type: 'content'; value: Array<{ type: 'image-data'; data: string; mediaType: string }> }

/** An API that checks each saved design for open questions. */
const createSyncManagerForDesign = (designQuestionsResolved: boolean) =>
	createRecordingSyncManager(() => ({
		status: 'saved',
		artifactId: 'design-artifact',
		designQuestionsResolved,
		isStale: false,
	}))

function createNoopServices(): HookServices {
	return {
		orpc: {
			integrations: {
				jira: { createRemoteLink: vi.fn(() => Promise.resolve({ created: true })) },
				linear: { createAttachment: vi.fn(() => Promise.resolve({ created: true })) },
			},
		} as unknown as HookServices['orpc'],
	}
}

async function withCodelayerHookTest<T>(
	fn: (ctx: { testDir: string; hook: ArtifactSyncHook; manager: RecordingSyncManager }) => Promise<T>,
	manager: RecordingSyncManager = createRecordingSyncManager(),
): Promise<T> {
	const testDir = await createUniqueTempDir('codelayer-artifact-sync-hook-test')
	await mkdir(join(testDir, '.humanlayer', 'tasks', taskSlug), { recursive: true })

	try {
		const hook = createCodelayerArtifactSyncHook(
			manager,
			sessionId,
			testDir,
			'task-uuid',
			taskSlug,
			null,
			null,
			createNoopServices(),
		)
		return await fn({ testDir, hook, manager })
	} finally {
		await flushFolderSyncManagers()
		await rm(testDir, { recursive: true, force: true })
	}
}

async function withCodelayerReadHookTest<T>(
	fn: (ctx: {
		testDir: string
		hook: ReturnType<typeof createCodelayerArtifactReadSyncHook>
		manager: RecordingSyncManager
	}) => Promise<T>,
	manager: RecordingSyncManager = createRecordingSyncManager(),
): Promise<T> {
	const testDir = await createUniqueTempDir('codelayer-artifact-read-sync-hook-test')
	await mkdir(join(testDir, '.humanlayer', 'tasks', taskSlug), { recursive: true })

	try {
		const hook = createCodelayerArtifactReadSyncHook(manager, sessionId, testDir, 'task-uuid', taskSlug)
		return await fn({ testDir, hook, manager })
	} finally {
		await flushFolderSyncManagers()
		await rm(testDir, { recursive: true, force: true })
	}
}

function createCtx(toolName: string, input: Record<string, unknown>, output: TestToolOutput = 'patched output') {
	const hookState: Record<string, unknown> = {}
	return {
		toolName,
		toolCallId: 'tool-call-1',
		input,
		output,
		rawOutput: output,
		tool: { name: toolName, inputSchema: {} as any },
		getContextWindow: () => [],
		getState: <T>(key: string): T | undefined => hookState[key] as T | undefined,
		updateState: <T>(key: string, updater: (current: T | undefined) => T): void => {
			hookState[key] = updater(hookState[key] as T | undefined)
		},
		done: (result?: string) => ({ type: 'done' as const, ...(result ? { mutatedResult: result } : {}) }),
	}
}

describe('a file in a folder that another task shares', () => {
	const createManager = () =>
		createRecordingSyncManager(undefined, { name: 'design', sourceTaskId: 'source-task', sourcePath: 'tokens' })

	test.each(['write', 'edit'])('is not uploaded after a %s, and the agent hears why', async (toolName) => {
		await withCodelayerHookTest(async ({ testDir, hook, manager }) => {
			const file_path = join(testDir, '.humanlayer', 'tasks', taskSlug, 'design', 'colors.txt')
			const result = await hook(createCtx(toolName, { file_path, content: 'red' }, 'tool output'))
			expect(result.mutatedResult).toMatch(/^tool output\n/)
			expect(result.mutatedResult).toContain('design/colors.txt is in a shared folder, which is read-only here')
			expect(manager.sent).toEqual([])
		}, createManager())
	})

	test('is not uploaded after a read, and the agent hears where it comes from', async () => {
		await withCodelayerReadHookTest(async ({ testDir, hook, manager }) => {
			const file_path = join(testDir, '.humanlayer', 'tasks', taskSlug, 'design', 'colors.txt')
			const result = await hook(createCtx('read', { file_path }, 'blue'))
			expect(result.mutatedResult).toContain('design/ comes from tokens/ in the task source-task')
			expect(manager.sent).toEqual([])
		}, createManager())
	})
})

describe('createCodelayerArtifactSyncHook', () => {
	test.each(['write', 'edit'])('reports and skips a %s in the task trash root', async (toolName) => {
		await withCodelayerHookTest(async ({ testDir, hook, manager }) => {
			const trashDir = join(testDir, '.humanlayer', 'tasks', taskSlug, '.trash')
			const artifactPath = join(trashDir, 'plan.md')
			await mkdir(trashDir, { recursive: true })
			await writeFile(artifactPath, '# Deleted plan')

			const result = await hook(
				createCtx(toolName, {
					file_path: artifactPath,
					...(toolName === 'write' ? { content: '# Deleted plan' } : {}),
				}),
			)

			expect(manager.sent).toHaveLength(0)
			expect(result.mutatedResult).toEqual(expect.any(String))
		})
	})

	test.each(['bash', 'shell'])('uploads files a %s command left in the task directory', async (toolName) => {
		await withCodelayerHookTest(async ({ testDir, hook, manager }) => {
			const taskDir = join(testDir, '.humanlayer', 'tasks', taskSlug)
			await writeFile(join(taskDir, 'shot.png'), Buffer.from([1, 2, 3]))
			await writeFile(join(taskDir, 'notes.md'), '# notes')

			const result = await hook(createCtx(toolName, { command: 'cp /tmp/shot.png .' }))

			expect(manager.sent.map((file) => file.name).sort()).toEqual(['notes.md', 'shot.png'])
			expect(result.mutatedResult).toEqual(expect.any(String))
		})
	})

	test('says when a command starts, and that it ended before the scan', async () => {
		await withCodelayerHookTest(async ({ hook, manager }) => {
			const start = createCodelayerCommandStartHook(manager)
			const next = (toolName: string) =>
				({ ...createCtx(toolName, {}), next: () => ({ type: 'next' }) }) as unknown as Parameters<
					typeof start
				>[0]

			expect(await start(next('read'))).toEqual({ type: 'next' })
			expect(await start(next('bash'))).toEqual({ type: 'next' })
			expect(manager.heard).toEqual(['tool-call-1 started'])

			await hook(createCtx('bash', { command: 'ls' }))
			expect(manager.heard).toEqual(['tool-call-1 started', 'tool-call-1 ended', 'scan'])
		})
	})

	test('a patch that moves and edits a task file names the move', async () => {
		const manager = createRecordingSyncManager()
		const compareFolder = vi.fn(async () => undefined)
		manager.compareFolder = compareFolder
		await withCodelayerHookTest(async ({ hook }) => {
			const path = `.humanlayer/tasks/${taskSlug}/plan.md`
			const patch_text = `*** Begin Patch
*** Update File: ${path}
*** Move to: ${path.replace('plan.md', 'old.md')}
@@
-draft
+final
*** End Patch`
			await hook(createCtx('apply_patch', { patch_text }))
			expect(compareFolder).toHaveBeenCalledWith(expect.any(Function), [{ from: 'plan.md', to: 'old.md' }])
		}, manager)
	})

	test('reports nothing when a shell command changed no task files', async () => {
		await withCodelayerHookTest(async ({ hook, manager }) => {
			const result = await hook(createCtx('bash', { command: 'ls' }))
			expect(manager.sent).toHaveLength(0)
			expect(result.mutatedResult).toBeUndefined()
		})
	})

	describe('design questions', () => {
		const documentOf = (type: string) => `---\ntype: ${type}\n---\n\n# Design\n`
		const resolvedNote = 'No open design questions remain.'

		/** Runs a tool on a document, with an API that answers whether its questions are resolved. */
		async function runOnDocument(toolName: string, documentType: string, designQuestionsResolved = true) {
			const manager = createSyncManagerForDesign(designQuestionsResolved)
			const run = async (ctx: { testDir: string; hook: ArtifactSyncHook }) => {
				const path = join(ctx.testDir, '.humanlayer', 'tasks', taskSlug, 'design.md')
				const content = documentOf(documentType)
				await writeFile(path, content)
				const input =
					toolName === 'apply_patch'
						? {
								patch_text: `*** Begin Patch
*** Update File: .humanlayer/tasks/${taskSlug}/design.md
@@
-Questions open.
+Question content changed.
*** End Patch`,
							}
						: { file_path: path, ...(toolName === 'write' ? { content } : {}) }
				return ctx.hook(createCtx(toolName, input))
			}
			const result =
				toolName === 'read'
					? await withCodelayerReadHookTest(run, manager)
					: await withCodelayerHookTest(run, manager)
			return { result, sent: manager.sent }
		}

		test.each([
			['write', 'Write'],
			['edit', 'Edit'],
			['read', 'Read'],
			['apply_patch', 'Edit'],
		])('adds the resolved template instruction after %s when none are open', async (toolName, operationType) => {
			const { result, sent } = await runOnDocument(toolName, 'design-discussion')

			expect(sent).toMatchObject([{ name: 'design.md', operation: { type: operationType } }])
			expect(result.mutatedResult).toContain(resolvedNote)
		})

		test('adds no instruction while questions are open', async () => {
			const { result } = await runOnDocument('write', 'design-discussion', false)
			expect(result.mutatedResult).not.toContain(resolvedNote)
		})

		test.each(['design-prd', 'design-tdd'])('adds no instruction for an interactive %s', async (documentType) => {
			const { result, sent } = await runOnDocument('write', documentType)
			expect(sent).toHaveLength(1)
			expect(result.mutatedResult).not.toContain(resolvedNote)
		})
	})

	test.each(['Add', 'Update'])('apply_patch sends a nested file after %s File', async (action) => {
		await withCodelayerHookTest(async ({ hook, manager }) => {
			const result = await hook(
				createCtx('apply_patch', {
					patch_text: `*** Begin Patch
*** ${action} File: .humanlayer/tasks/${taskSlug}/drafts/poem.md
@@
-The bugs are small, but bright and sly,
+The rough edges whisper, then recede,
*** End Patch`,
				}),
			)

			expect(manager.sent).toMatchObject([{ name: 'drafts/poem.md', operation: { type: 'Edit' } }])
			expect(result.type).toBe('done')
			expect(result.mutatedResult).toEqual(expect.any(String))
		})
	})

	test('apply_patch syncs only current task artifacts mentioned in patch text', async () => {
		await withCodelayerHookTest(async ({ hook, manager }) => {
			const result = await hook(
				createCtx('apply_patch', {
					patch_text: `*** Begin Patch
*** Update File: src/index.ts
@@
-old
+new
*** Update File: .humanlayer/tasks/${taskSlug}/research/research.md
@@
-draft
+final
*** Update File: .humanlayer/tasks/${taskSlug}/plans/plan.md
@@
-draft
+final
*** End Patch`,
				}),
			)

			expect(manager.sent.map((file) => file.name).sort()).toEqual(['plans/plan.md', 'research/research.md'])
			expect(result.type).toBe('done')
			expect(result.mutatedResult).toEqual(expect.any(String))
		})
	})

	test.each([
		['deletes', `*** Delete File: .humanlayer/tasks/${taskSlug}/plan.md`],
		['moves away', `*** Update File: .humanlayer/tasks/${taskSlug}/plan.md\n*** Move to: docs/plan.md`],
	])('looks for moved and deleted files after a patch that only %s a task file', async (_, patch) => {
		const manager = createRecordingSyncManager()
		const moved = { artifactId: 'a', from: 'plan.md', to: 'old/plan.md', isNewVersion: false }
		manager.compareFolder = async () => ({
			diff: { moves: [moved], deletes: [], uploads: [] },
			vanished: new Map(),
			unclear: [],
			unreadable: [],
			recordedNames: new Map(),
			versions: new Map(),
		})
		manager.applyFolderChanges = async () => ({ moved: [moved], deleted: [], postponed: [] })
		await withCodelayerHookTest(async ({ hook }) => {
			const result = await hook(
				createCtx('apply_patch', { patch_text: `*** Begin Patch\n${patch}\n*** End Patch` }),
			)
			expect(result.mutatedResult).toContain('plan.md is now old/plan.md')
		}, manager)
	})

	test('apply_patch skips sync when patch does not touch current task artifacts', async () => {
		await withCodelayerHookTest(async ({ hook, manager }) => {
			const result = await hook(
				createCtx('apply_patch', {
					patch_text: `*** Begin Patch
*** Update File: src/index.ts
@@
-old
+new
*** End Patch`,
				}),
			)

			expect(manager.sent).toHaveLength(0)
			expect(result).toEqual({ type: 'done' })
		})
	})

	test('apply_patch reports and skips files in the task trash root', async () => {
		await withCodelayerHookTest(async ({ hook, manager }) => {
			const result = await hook(
				createCtx('apply_patch', {
					patch_text: `*** Begin Patch
*** Update File: .humanlayer/tasks/${taskSlug}/.trash/plan.md
@@
-old
+new
*** End Patch`,
				}),
			)

			expect(manager.sent).toHaveLength(0)
			expect(result.mutatedResult).toEqual(expect.any(String))
		})
	})

	test('read reports and skips files in the task trash root', async () => {
		await withCodelayerReadHookTest(async ({ testDir, hook, manager }) => {
			const trashDir = join(testDir, '.humanlayer', 'tasks', taskSlug, '.trash')
			const artifactPath = join(trashDir, 'plan.md')
			await mkdir(trashDir, { recursive: true })
			await writeFile(artifactPath, '# Deleted plan')

			const result = await hook(createCtx('read', { file_path: artifactPath }))

			expect(manager.sent).toHaveLength(0)
			expect(result.mutatedResult).toEqual(expect.any(String))
		})
	})

	test('read sync does not mutate multimodal tool output', async () => {
		await withCodelayerReadHookTest(async ({ testDir, hook }) => {
			const artifactPath = join(testDir, '.humanlayer', 'tasks', taskSlug, 'image.png')
			await writeFile(artifactPath, new Uint8Array([0x89, 0x50, 0x4e, 0x47]))

			const result = await hook(
				createCtx(
					'read',
					{ file_path: artifactPath },
					{ type: 'content', value: [{ type: 'image-data', data: 'iVBORw0=', mediaType: 'image/png' }] },
				),
			)

			expect(result).toEqual({ type: 'done' })
		})
	})
})

describe('a rejected upload', () => {
	const content = '# Plan'
	const patch = `*** Begin Patch
*** Update File: .humanlayer/tasks/${taskSlug}/plan.md
@@
-draft
+final
*** End Patch`

	test.each([
		['write', (path: string) => ({ file_path: path, content })],
		['edit', (path: string) => ({ file_path: path, old_string: 'Old', new_string: 'Plan' })],
		['apply_patch', () => ({ patch_text: patch })],
		['read', (path: string) => ({ file_path: path })],
		['bash', () => ({ command: 'cp /tmp/plan.md .' })],
	])('from %s leaves the file alone and tells the agent', async (toolName, inputFor) => {
		await withRefusingCloud(async ({ folder, hookFor }) => {
			const path = join(folder, 'plan.md')
			await writeFile(path, content)

			const result = await hookFor(toolName)(createCtx(toolName, inputFor(path), 'tool output'))

			expect(result.mutatedResult).toMatch(/^tool output\n/)
			expect(result.mutatedResult).toContain('- plan.md: Edit permission required')
			expect(await readFile(path, 'utf8')).toBe(content)
		})
	})

	test('is mentioned once by shell commands, until the file changes', async () => {
		await withRefusingCloud(async ({ folder, hookFor }) => {
			const path = join(folder, 'plan.md')
			const shell = hookFor('bash')
			const run = () => shell(createCtx('bash', { command: 'ls' }))
			await writeFile(path, content)

			const results = [await run(), await run()]
			await writeFile(path, 'a longer plan')
			results.push(await run())

			expect(results.map((result) => result.mutatedResult !== undefined)).toEqual([true, false, true])
		})
	})

	test('that a tool reported is not mentioned again by a command or a read of the same version', async () => {
		await withRefusingCloud(async ({ folder, hookFor }) => {
			const path = join(folder, 'plan.md')
			await writeFile(path, content)
			const mentions = async (toolName: string, input: Record<string, unknown>) =>
				(await hookFor(toolName)(createCtx(toolName, input))).mutatedResult !== undefined

			const results = [
				await mentions('write', { file_path: path, content }),
				await mentions('bash', { command: 'ls' }),
				await mentions('read', { file_path: path }),
			]
			await writeFile(path, 'a longer plan')
			results.push(await mentions('bash', { command: 'ls' }))

			expect(results).toEqual([true, false, false, true])
		})
	})

	async function withRefusingCloud(
		use: (context: {
			folder: string
			hookFor: (toolName: string) => ReturnType<typeof createCodelayerArtifactSyncHook>
		}) => Promise<void>,
	) {
		const testDir = await createUniqueTempDir('codelayer-rejected-upload-test')
		const folder = join(testDir, '.humanlayer', 'tasks', taskSlug)
		await mkdir(folder, { recursive: true })
		const { manager, cloud } = createFolderSyncManager({ folder })
		cloud.refusal = refusedByApi('Edit permission required')
		try {
			await use({
				folder,
				hookFor: (toolName) =>
					toolName === 'read'
						? createCodelayerArtifactReadSyncHook(manager, sessionId, testDir, 'task-uuid', taskSlug)
						: createCodelayerArtifactSyncHook(
								manager,
								sessionId,
								testDir,
								'task-uuid',
								taskSlug,
								null,
								null,
								createNoopServices(),
							),
			})
		} finally {
			await flushFolderSyncManagers()
			await rm(testDir, { recursive: true, force: true })
		}
	}
})

describe('an edit that a newer version from the cloud replaced', () => {
	test('the next file tool says once where the edit is', async () => {
		const testDir = await createUniqueTempDir('codelayer-trashed-edit-test')
		const folder = join(testDir, '.humanlayer', 'tasks', taskSlug)
		await mkdir(folder, { recursive: true })
		try {
			const path = join(folder, 'plan.md')
			await writeFile(path, 'v1')
			const { manager, folder: taskFolder } = createFolderSyncManager({ folder })
			const { artifactId } = (await manager.send({ name: 'plan.md', path })) as { artifactId: string }
			await writeFile(path, 'mine')
			const content = 'theirs'
			const row = { id: artifactId, file_name: 'plan.md', content, content_hash: hashText(content) }
			await taskFolder.applyRow({ ...row, storage_type: 'postgres', is_deleted: false } as ArtifactData)
			const hook = createCodelayerArtifactSyncHook(
				manager,
				sessionId,
				testDir,
				'task-uuid',
				taskSlug,
				null,
				null,
				createNoopServices(),
			)
			const read = () => hook(createCtx('read', { file_path: join(folder, 'other.md') }, 'tool output'))

			expect((await read()).mutatedResult).toContain('- plan.md (your version is now .trash/plan.md)')
			expect((await read()).mutatedResult).toBeUndefined()
		} finally {
			await flushFolderSyncManagers()
			await rm(testDir, { recursive: true, force: true })
		}
	})
})

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { it } from '@effect/vitest'
import { codingTools } from '@humanlayer/fold-agent'
import {
	AgentId,
	type FoldTool,
	type HookConfig,
	HookRunner,
	layerInMemoryEventLog,
	layerHookRunner,
	layerLiveIdFactory,
	type PostToolUseHookInput,
	StopController,
	ToolCallId,
} from '@humanlayer/fold-core'
import { Effect, Fiber, Layer } from 'effect'
import { afterAll, describe, expect, vi } from 'vitest'

import { DaemonApi } from '@/effects/services/daemon-api/daemon-api.service'
import type { FoldHostServices } from '@/effects/services/fold-sessions/fold-host-services'
import {
	makeFoldArtifactReadSyncHook,
	makeFoldArtifactWriteSyncHook,
	makeFoldCommitAttributionHook,
	makeFoldShellSync,
	makeFoldTaskDiffCaptureHook,
	makeFoldWorkflowRoutingHook,
} from '@/effects/services/fold-sessions/fold-product-hooks'
import { TaskDiffServiceRegistry } from '@/effects/services/task-diff/task-diff-service-registry.service'
import type { ISyncManager } from '@/lib/sync-service-types'

import { createUniqueTempDir } from '../helpers/concurrency'
import { createFolderSyncManager, flushFolderSyncManagers, refusedByApi } from '../helpers/folder-sync-manager'
import { createRecordingSyncManager } from '../helpers/recording-sync-manager'
import { runFoldTool } from '../helpers/run-fold-tool'
import { UnusedGitRequirements } from '../helpers/unused-repository-requirements'
import { makeMockDaemonApi } from '../mocks/daemon-api.mock'

// Artifact storage lives under homedir(); point it at a private folder so these tests never read
// files another test (or a real task) left in ~/.humanlayer/riptide/artifacts.
const testHome = vi.hoisted(async () => {
	const { mkdtemp } = await import('node:fs/promises')
	const { tmpdir } = await vi.importActual<typeof import('node:os')>('node:os')
	const { join } = await import('node:path')
	return mkdtemp(join(tmpdir(), 'fold-product-hooks-home-'))
})
vi.mock('node:os', async (importOriginal) => {
	const os = await importOriginal<typeof import('node:os')>()
	const home = await testHome
	return { ...os, default: { ...os, homedir: () => home }, homedir: () => home }
})
afterAll(async () => rm(await testHome, { recursive: true, force: true }))

const runPostToolHooks = (
	hooks: HookConfig['postToolUse'],
	input: Pick<PostToolUseHookInput, 'toolName' | 'originalInput' | 'executedInput' | 'handlerResult' | 'result'>,
) =>
	Effect.gen(function* () {
		const runner = yield* HookRunner
		return yield* runner.postToolUse({
			...input,
			agentId: AgentId.create(),
			parentAgentId: null,
			toolCallId: ToolCallId.create(),
			isFailure: false,
		})
	}).pipe(
		Effect.provideService(StopController, {
			requestStop: () => Effect.void,
			isStopRequested: Effect.succeed(false),
		}),
		Effect.provide(
			layerHookRunner({ postToolUse: hooks }).pipe(
				Layer.provide(Layer.mergeAll(layerInMemoryEventLog, layerLiveIdFactory)),
			),
		),
	)

const makeTaskWithArtifactHooks = Effect.gen(function* () {
	const cwd = yield* Effect.acquireRelease(
		Effect.promise(() => createUniqueTempDir('fold-artifact-hooks-test')),
		(path) =>
			Effect.promise(async () => {
				await flushFolderSyncManagers()
				await rm(path, { recursive: true, force: true })
			}),
	)
	const folder = join(cwd, '.humanlayer', 'tasks', 'task-slug')
	yield* Effect.promise(() => mkdir(folder, { recursive: true }))
	const { manager, upserts, cloud } = createFolderSyncManager({ folder })
	const input = {
		syncManager: manager,
		sessionId: 'session-1',
		workingDirectory: cwd,
		taskId: crypto.randomUUID(),
		taskSlug: 'task-slug',
		ticketId: null,
		ticketProvider: null,
	}
	const hookFor = (toolName: string) => {
		if (toolName === 'read') return makeFoldArtifactReadSyncHook(input)
		return makeFoldArtifactWriteSyncHook(input).pipe(Effect.provideService(DaemonApi, makeMockDaemonApi()))
	}
	return { folder, cwd, hookFor, upserts, cloud, manager }
})

describe('Fold product hooks', () => {
	it.effect('routes only the executed namespaced RPI skill and appends guidance', () =>
		Effect.gen(function* () {
			const hook = yield* makeFoldWorkflowRoutingHook({
				sessionId: 'session-1',
				workflowType: 'rpi',
				worktreeTiming: 'now',
				isInWorktree: false,
			})

			const routed = yield* runPostToolHooks([hook], {
				toolName: 'skill',
				originalInput: { name: 'create-plan' },
				executedInput: { name: 'rpi:create-plan' },
				handlerResult: { _tag: 'text', text: 'loaded' },
				result: { _tag: 'text', text: 'loaded' },
			})
			const bare = yield* runPostToolHooks([hook], {
				toolName: 'skill',
				originalInput: { name: 'create-plan' },
				executedInput: { name: 'create-plan' },
				handlerResult: { _tag: 'text', text: 'loaded' },
				result: { _tag: 'text', text: 'loaded' },
			})

			expect(routed).toMatchObject({ _tag: 'replace', isFailure: false })
			if (routed._tag === 'replace')
				expect(routed.result).toMatchObject({
					_tag: 'text',
					text: expect.stringContaining('/rpi:implement-plan'),
				})
			expect(bare).toEqual({ _tag: 'keep' })
		}),
	)

	it.effect('preserves a preceding hook result when artifact synchronization fails', () =>
		Effect.gen(function* () {
			const hook = yield* makeFoldArtifactWriteSyncHook({
				syncManager: createRecordingSyncManager(() => ({ status: 'failed', reason: 'sync unavailable' })),
				sessionId: 'session-1',
				workingDirectory: '/repo',
				taskId: 'task-1',
				taskSlug: 'task-slug',
				ticketId: null,
				ticketProvider: null,
			}).pipe(Effect.provideService(DaemonApi, makeMockDaemonApi()))
			const result = yield* runPostToolHooks(
				[
					{
						name: 'decorate',
						handler: () =>
							Effect.succeed({ _tag: 'replace' as const, result: 'decorated', isFailure: false }),
					},
					hook,
				],
				{
					toolName: 'write',
					originalInput: { path: '/repo/.humanlayer/tasks/task-slug/plan.md', content: 'one' },
					executedInput: { path: '/repo/.humanlayer/tasks/task-slug/plan.md', content: 'two' },
					handlerResult: 'written',
					result: 'written',
				},
			)

			expect(result).toEqual({ _tag: 'replace', result: 'decorated', isFailure: false })
		}),
	)

	const runCommand = (syncManager: ISyncManager, cwd: string, command: string) =>
		Effect.gen(function* () {
			const withSync = yield* makeFoldShellSync({
				syncManager,
				sessionId: 'session-1',
				workingDirectory: cwd,
				taskId: crypto.randomUUID(),
				taskSlug: 'task-slug',
				ticketId: null,
				ticketProvider: null,
			}).pipe(Effect.provideService(DaemonApi, makeMockDaemonApi()))
			const tools: FoldTool<FoldHostServices>[] = codingTools({ cwd }).map(withSync)
			const bash = tools.find((tool) => tool.name === 'bash')
			if (!bash) return yield* Effect.die('Fold has no bash tool')
			return yield* runFoldTool({ tool: bash, parameters: { command } })
		})
	const startAndEnd = [expect.stringContaining(' started'), expect.stringContaining(' ended')]

	it.effect('syncs what a command did after it ended, also when it failed', () =>
		Effect.gen(function* () {
			const { folder, cwd } = yield* makeTaskWithArtifactHooks
			const outcomes = [
				[0, 'Success'],
				[3, 'Failure'],
			] as const
			for (const [exitCode, outcome] of outcomes) {
				const syncManager = createRecordingSyncManager(() => ({
					status: 'refused',
					reason: 'Edit permission required',
				}))
				const command = `echo ${exitCode} > '${folder}/plan.md'; echo said this; exit ${exitCode}`

				const exit = yield* Effect.exit(runCommand(syncManager, cwd, command))

				expect(exit._tag).toBe(outcome)
				expect(JSON.stringify(exit)).toMatch(/said this.*- plan\.md: Edit permission required/)
				expect(syncManager.sent).toMatchObject([{ name: 'plan.md' }])
				expect(syncManager.heard).toEqual([...startAndEnd, 'scan'])
			}
		}),
	)

	it.effect('hears that a command ended when the agent is interrupted', () =>
		Effect.gen(function* () {
			const { cwd } = yield* makeTaskWithArtifactHooks
			const syncManager = createRecordingSyncManager()
			const running = yield* Effect.forkChild(runCommand(syncManager, cwd, 'sleep 60'))
			yield* Effect.promise(() => vi.waitFor(() => expect(syncManager.heard).toHaveLength(1)))
			yield* Fiber.interrupt(running)
			expect(syncManager.heard).toEqual(startAndEnd)
		}),
	)

	it.effect('a patch that moves and edits a task file names the move', () =>
		Effect.gen(function* () {
			const compareFolder = vi.fn(async () => undefined)
			const hook = yield* makeFoldArtifactWriteSyncHook({
				syncManager: { ...createRecordingSyncManager(), compareFolder },
				sessionId: 'session-1',
				workingDirectory: '/repo',
				taskId: 'task-1',
				taskSlug: 'task-slug',
				ticketId: null,
				ticketProvider: null,
			}).pipe(Effect.provideService(DaemonApi, makeMockDaemonApi()))
			const folder = '.humanlayer/tasks/task-slug'
			const patch_text = [
				'*** Begin Patch',
				`*** Update File: ${folder}/plan.md`,
				`*** Move to: ${folder}/old.md`,
				'@@\n-a\n+b',
				'*** End Patch',
			].join('\n')

			yield* runPostToolHooks([hook], {
				toolName: 'apply_patch',
				originalInput: { patch_text },
				executedInput: { patch_text },
				handlerResult: { _tag: 'text', text: 'patched' },
				result: { _tag: 'text', text: 'patched' },
			})

			expect(compareFolder).toHaveBeenCalledWith(expect.any(Function), [{ from: 'plan.md', to: 'old.md' }])
		}),
	)

	const patchOf = (...paths: string[]) =>
		['*** Begin Patch', ...paths.map((path) => `*** Update File: ${path}\n@@\n-a\n+b`), '*** End Patch'].join('\n')

	for (const { toolName, inputFor } of [
		{ toolName: 'write', inputFor: (path: string) => ({ path: path, content: '# Plan' }) },
		{
			toolName: 'edit',
			inputFor: (path: string) => ({ path: path, old_string: 'Old', new_string: 'Plan' }),
		},
		{ toolName: 'apply_patch', inputFor: (path: string) => ({ patch_text: patchOf(path, `${path}.gone`) }) },
		{ toolName: 'read', inputFor: (path: string) => ({ path: path }) },
	])
		it.effect(`leaves the file alone and tells the agent when an upload after ${toolName} is rejected`, () =>
			Effect.gen(function* () {
				const { folder, hookFor, cloud } = yield* makeTaskWithArtifactHooks
				cloud.refusal = refusedByApi('Edit permission required')
				const path = join(folder, 'plan.md')
				yield* Effect.promise(() => writeFile(path, '# Plan'))

				const result = yield* runPostToolHooks([yield* hookFor(toolName)], {
					toolName,
					originalInput: inputFor(path),
					executedInput: inputFor(path),
					handlerResult: { _tag: 'text', text: 'tool output' },
					result: { _tag: 'text', text: 'tool output' },
				})

				expect(result).toMatchObject({ _tag: 'replace', isFailure: false })
				const reported = JSON.stringify(result)
				expect(reported).toContain('tool output')
				expect(reported).toContain('- plan.md: Edit permission required')
				expect(reported).not.toContain('plan.md.gone')
				expect(yield* Effect.promise(() => readFile(path, 'utf8'))).toBe('# Plan')
			}),
		)

	it.effect('tells the agent once about a refused file that a patch and the next command both send', () =>
		Effect.gen(function* () {
			const { folder, cwd, hookFor, cloud, manager } = yield* makeTaskWithArtifactHooks
			cloud.refusal = refusedByApi('Edit permission required')
			const path = join(folder, 'plan.md')
			yield* Effect.promise(() => writeFile(path, '# Plan'))
			const input = { patch_text: patchOf(path) }
			const output = { _tag: 'text', text: 'patched' }

			const patched = yield* runPostToolHooks([yield* hookFor('apply_patch')], {
				toolName: 'apply_patch',
				originalInput: input,
				executedInput: input,
				handlerResult: output,
				result: output,
			})
			const command = yield* runCommand(manager, cwd, 'echo listed')

			expect(JSON.stringify(patched)).toContain('- plan.md: Edit permission required')
			expect(JSON.stringify(command)).toContain('listed')
			expect(JSON.stringify(command)).not.toContain('plan.md')
		}),
	)

	for (const toolName of ['write', 'read'] as const)
		it.effect(`does not upload a file in a shared folder after a ${toolName}, and says where it comes from`, () =>
			Effect.gen(function* () {
				const folder = { name: 'design', sourceTaskId: 'source-task', sourcePath: 'tokens' }
				const syncManager = createRecordingSyncManager(undefined, folder)
				const make = toolName === 'read' ? makeFoldArtifactReadSyncHook : makeFoldArtifactWriteSyncHook
				const hook = yield* make({
					syncManager,
					sessionId: 'session-1',
					workingDirectory: '/repo',
					taskId: 'task-1',
					taskSlug: 'task-slug',
					ticketId: null,
					ticketProvider: null,
				}).pipe(Effect.provideService(DaemonApi, makeMockDaemonApi()))
				const toolInput = { path: '/repo/.humanlayer/tasks/task-slug/design/colors.txt', content: 'red' }

				const result = yield* runPostToolHooks([hook], {
					toolName,
					originalInput: toolInput,
					executedInput: toolInput,
					handlerResult: { _tag: 'text', text: 'tool output' },
					result: { _tag: 'text', text: 'tool output' },
				})

				expect(result).toMatchObject({ _tag: 'replace', isFailure: false })
				expect(JSON.stringify(result)).toContain('tool output')
				expect(JSON.stringify(result)).toContain('design/ comes from tokens/ in the task source-task')
				expect(syncManager.sent).toEqual([])
			}),
		)

	it.effect('does not upload a file again when the agent reads it', () =>
		Effect.gen(function* () {
			const { folder, hookFor, upserts } = yield* makeTaskWithArtifactHooks
			const path = join(folder, 'plan.md')
			yield* Effect.promise(() => writeFile(path, '# Plan'))
			const hook = yield* hookFor('read')
			const read = runPostToolHooks([hook], {
				toolName: 'read',
				originalInput: { path: path },
				executedInput: { path: path },
				handlerResult: { _tag: 'text', text: '# Plan' },
				result: { _tag: 'text', text: '# Plan' },
			})

			const results = [yield* read, yield* read]

			expect(upserts).toMatchObject([{ fileName: 'plan.md', operationType: 'Read' }])
			for (const result of results) expect(JSON.stringify(result)).toContain('Artifact synced to cloud')
		}),
	)

	it.effect('schedules task diff capture only after successful mutating tools', () =>
		Effect.gen(function* () {
			const captures: Array<{ taskId: string; sessionId: string }> = []
			const hook = yield* makeFoldTaskDiffCaptureHook({ taskId: 'task-1', sessionId: 'session-1' }).pipe(
				Effect.provide(UnusedGitRequirements),
				Effect.provideService(TaskDiffServiceRegistry, {
					requestCapture: (input) =>
						Effect.sync(() => {
							captures.push(input)
						}),
					registerWorkspace: () => Effect.void,
					suspendWorkspace: () => Effect.void,
					resumeWorkspace: () => Effect.void,
					drain: Effect.void,
				}),
			)

			for (const toolName of ['write', 'edit', 'apply_patch', 'bash']) {
				yield* runPostToolHooks([hook], {
					toolName,
					originalInput: {},
					executedInput: {},
					handlerResult: {},
					result: {},
				})
			}
			yield* runPostToolHooks([hook], {
				toolName: 'read',
				originalInput: {},
				executedInput: {},
				handlerResult: {},
				result: {},
			})

			expect(captures).toEqual([
				{ taskId: 'task-1', sessionId: 'session-1' },
				{ taskId: 'task-1', sessionId: 'session-1' },
				{ taskId: 'task-1', sessionId: 'session-1' },
				{ taskId: 'task-1', sessionId: 'session-1' },
			])
		}),
	)

	it.effect('records successful Fold tool inputs and preserves results when attribution fails', () =>
		Effect.gen(function* () {
			const recorded: unknown[] = []
			const hook = yield* makeFoldCommitAttributionHook({
				sessionId: 'session-1',
				workingDirectory: '/workspace',
				recordActivity: (input) => {
					recorded.push(input)
					throw new Error('injected attribution failure')
				},
			})

			const result = yield* runPostToolHooks([hook], {
				toolName: 'edit',
				originalInput: { oldText: 'before' },
				executedInput: { oldText: 'before', newText: 'after' },
				handlerResult: { _tag: 'text', text: 'edited' },
				result: { _tag: 'text', text: 'edited' },
			})

			expect(result).toEqual({ _tag: 'keep' })
			expect(recorded).toEqual([
				{
					workingDirectory: '/workspace',
					sessionId: 'session-1',
					toolName: 'edit',
					toolInput: { oldText: 'before', newText: 'after' },
				},
			])
		}),
	)
})

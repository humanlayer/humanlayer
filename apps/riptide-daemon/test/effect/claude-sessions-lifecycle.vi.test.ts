import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import * as BunServices from '@effect/platform-bun/BunServices'
import { describe, it } from '@effect/vitest'
import { Deferred, Effect, Fiber, Layer, Logger, Option, Queue, Stream } from 'effect'
import * as ConfigProvider from 'effect/ConfigProvider'
import { TestClock } from 'effect/testing'

import type { DaemonServices } from '@/agents/claudecode/types'
import { ClaudeProcessEnvironment } from '@/effects/services/claude-sessions/claude-process-environment'
import { makeClaudeSessionsLive } from '@/effects/services/claude-sessions/claude-sessions.live'
import { ClaudeSessions } from '@/effects/services/claude-sessions/claude-sessions.service'
import { makeClaudeSdkLive } from '@/effects/services/claude-sessions/sdk/claude-sdk-session.layer'
import { ClaudeSdk } from '@/effects/services/claude-sessions/sdk/claude-sdk-session.service'
import { DaemonApi } from '@/effects/services/daemon-api/daemon-api.service'
import { DaemonCollections } from '@/effects/services/daemon-collections/daemon-collections.service'
import { DaemonTaskSync } from '@/effects/services/daemon-task-sync'
import { DurableStreamFetch } from '@/effects/services/stream-producer/durable-stream-fetch'
import { GitRunnerConfigurationLive } from '@/effects/services/task-diff/git-command-runner.layer'
import { TaskDiffServiceRegistry } from '@/effects/services/task-diff/task-diff-service-registry.service'
import { HostUsageLimitsLive } from '@/lib/usage-limits/host-usage-limits'

import { makeBasicEffectSession, makeSessionContext } from '../fixtures/effect-claude-runtime'
import { makeSdkShapedQuery } from '../mocks/claude-sdk-query.mock'
import { makeMockTaskWorkspaceContextLayer } from '../mocks/task-workspace-context.mock'

interface LifecycleControls {
	readonly events: Queue.Queue<SDKMessage>
	readonly closes: Queue.Queue<void>
	readonly sentPrompts: Queue.Queue<string>
	readonly readyForInput: Queue.Queue<void>
}

const resultEvent = { type: 'result', subtype: 'success' } as SDKMessage

function makeLifecycleDependencies(
	controls: LifecycleControls,
	overrides?: {
		readonly createConversationEvent?: () => Effect.Effect<{
			readonly eventId: string
			readonly transactionId: string
		}>
		readonly durableStreamFetch?: typeof fetch
	},
) {
	const collections = {
		sessions: { subscribeChanges: () => ({ unsubscribe: () => {} }) },
		approvals: { subscribeChanges: () => ({ unsubscribe: () => {} }) },
		tasks: { toArray: [] },
		workspaceSetup: { toArray: [] },
	} as unknown as DaemonServices['collections']
	return Layer.mergeAll(
		GitRunnerConfigurationLive,
		HostUsageLimitsLive,
		Layer.succeed(
			ConfigProvider.ConfigProvider,
			ConfigProvider.fromUnknown({
				HOME: '/tmp',
				PATH: process.env.PATH ?? '',
				HUMANLAYER_CLAUDE_PATH: '/bin/echo',
				RIPTIDE_CLAUDE_SESSION_IDLE_TTL: '10 minutes',
				RIPTIDE_SYNC_ORIGIN: 'http://127.0.0.1:1',
			}),
		),
		Layer.succeed(DaemonApi, {
			updateProviderLogin: () => Effect.die('unused'),
			getWorkspaceRepositoryStatus: () => Effect.die('unused'),
			reportWorkspaceRepositoryResult: () => Effect.die('unused'),
			reportAgentCommands: () => Effect.die('unused'),
			getSessionWorkspaceSetup: () => Effect.die('unused'),
			getTaskWorkspaceContext: () => Effect.die('unused'),
			getSettings: () =>
				Effect.succeed({
					experimentalSubagentsEnabled: false,
					claudeCodeEffectRuntimeEnabled: false,
					haikuResearchSubagentsEnabled: false,
					jiraEnabled: false,
					linearEnabled: false,
					commitTrackingEnabled: false,
					prTrackingEnabled: false,
				}),
			listEnabledContextShards: () => Effect.succeed({ data: [] }),
			updateSession: (input) =>
				(input.status === 'ready_for_input'
					? Queue.offer(controls.readyForInput, undefined)
					: Effect.void
				).pipe(Effect.as({ success: true, transactionId: 'update-1' })),
			createConversationEvent: overrides?.createConversationEvent ?? (() => Effect.die('unused')),
			recordUsage: () => Effect.succeed({ recorded: 0 }),
			ensureConversationStream: (input) =>
				Effect.succeed({ sessionId: input.sessionId, status: 'exists' as const }),
			createApproval: () => Effect.die('unused'),
			appendFoldSessionEvent: () => Effect.die('unused'),
			listFoldSessionEvents: () => Effect.die('unused'),
			getArtifactComments: () => Effect.die('unused'),
			updateArtifactComments: () => Effect.die('unused'),
			replyToArtifactComment: () => Effect.die('unused'),
			getDiffComments: () => Effect.die('unused'),
			updateDiffComments: () => Effect.die('unused'),
			replyToDiffComment: () => Effect.die('unused'),
			researchLibrary: () => Effect.die('unused'),
			createLinearAttachment: () => Effect.die('unused'),
			createJiraRemoteLink: () => Effect.die('unused'),
			syncGitHubArtifactBacklink: () => Effect.die('unused'),
			updateWorkspaceSetup: () => Effect.die('unused'),
		}),
		makeMockTaskWorkspaceContextLayer(),
		Layer.succeed(DaemonCollections, {
			current: Effect.succeed(collections),
			sessionChanges: Stream.never,
			taskChanges: Stream.never,
			approvalChanges: Stream.never,
			workspaceSetupChanges: Stream.never,
			providerLoginChanges: Stream.never,
			workspaceSetups: Stream.never,
			workspaceSetupSessions: Stream.never,
			streamSessionChanges: () => Stream.never,
			streamApprovalChanges: () => Stream.never,
		}),
		Layer.succeed(DaemonTaskSync, { ensureTaskSync: () => Effect.die('unused') }),
		Layer.succeed(TaskDiffServiceRegistry, {
			requestCapture: () => Effect.die('unused'),
			registerWorkspace: () => Effect.die('unused'),
			suspendWorkspace: () => Effect.die('unused'),
			resumeWorkspace: () => Effect.die('unused'),
			drain: Effect.void,
		}),
		Layer.succeed(ClaudeProcessEnvironment, process.env),
		Layer.succeed(DurableStreamFetch, { fetch: overrides?.durableStreamFetch ?? fetch }),
	).pipe(Layer.provideMerge(BunServices.layer))
}

function makeClaudeSessionsTestLayer(
	controls: LifecycleControls,
	closeSession: (sessionId: string) => Effect.Effect<void> = () =>
		Queue.offer(controls.closes, undefined).pipe(Effect.asVoid),
) {
	const sdk = Layer.succeed(ClaudeSdk, {
		open: (input) =>
			Effect.succeed({
				output: Stream.never,
				input: {
					sendMessage: (prompt: string) => Queue.offer(controls.sentPrompts, prompt).pipe(Effect.asVoid),
					close: closeSession(input.sessionId),
				},
				controls: {
					interrupt: Effect.void,
					setModel: () => Effect.void,
					setPermissionMode: () => Effect.void,
					supportedCommands: Effect.succeed([]),
					readUsage: Effect.succeed(undefined),
				},
				markCompleted: Effect.void,
			}),
	})
	const processOpenSession: Parameters<typeof makeClaudeSessionsLive>[0] = (input) => {
		const completeResult = (input.onResult ?? Effect.void).pipe(
			Effect.andThen(Queue.offer(controls.readyForInput, undefined)),
		)
		return completeResult.pipe(
			Effect.andThen(Stream.fromQueue(controls.events).pipe(Stream.runForEach(() => completeResult))),
		)
	}
	return makeClaudeSessionsLive(processOpenSession).pipe(
		Layer.provideMerge(sdk),
		Layer.provideMerge(makeLifecycleDependencies(controls)),
	)
}

const makeControls = Effect.gen(function* () {
	return {
		events: yield* Queue.unbounded<SDKMessage>(),
		closes: yield* Queue.unbounded<void>(),
		sentPrompts: yield* Queue.unbounded<string>(),
		readyForInput: yield* Queue.unbounded<void>(),
	}
})

describe('ClaudeSessionsLive lifecycle', () => {
	it.effect('closes the actual SDK resource when the completed session reaches its idle TTL', ({ expect }) =>
		Effect.gen(function* () {
			const controls = yield* makeControls
			const session = makeBasicEffectSession()
			yield* Effect.gen(function* () {
				const sessions = yield* ClaudeSessions
				yield* sessions.executeClaudeSession({
					context: makeSessionContext(session),
					setupArtifactPaths: () => Promise.reject('unused'),
				})
				yield* Queue.take(controls.readyForInput)
				yield* TestClock.adjust('10 minutes')
				yield* Queue.take(controls.closes)
				expect(yield* Queue.size(controls.closes)).toBe(0)
				expect(yield* sessions.stopClaudeSession({ sessionId: session.id })).toBe('not-active')
			}).pipe(Effect.provide(makeClaudeSessionsTestLayer(controls)), Effect.scoped)
		}),
	)

	it.effect('lists sessions idle between turns as active until they stop or reach the idle TTL', ({ expect }) =>
		Effect.gen(function* () {
			const controls = yield* makeControls
			const first = makeBasicEffectSession()
			const second = makeBasicEffectSession({ id: 'effect-session-2' })
			yield* Effect.gen(function* () {
				const sessions = yield* ClaudeSessions
				expect(yield* sessions.activeSessionIds).toEqual([])
				for (const session of [first, second]) {
					yield* sessions.executeClaudeSession({
						context: makeSessionContext(session),
						setupArtifactPaths: () => Promise.reject('unused'),
					})
					yield* Queue.take(controls.readyForInput)
				}
				expect(yield* sessions.activeSessionIds).toEqual([first.id, second.id])

				expect(yield* sessions.stopClaudeSession({ sessionId: second.id })).toBe('stopped')
				expect(yield* sessions.activeSessionIds).toEqual([first.id])

				yield* TestClock.adjust('10 minutes')
				yield* Queue.take(controls.closes)
				yield* Queue.take(controls.closes)
				expect(yield* sessions.activeSessionIds).toEqual([])
			}).pipe(Effect.provide(makeClaudeSessionsTestLayer(controls)), Effect.scoped)
		}),
	)

	it.effect('closes on explicit stop and cancels then rearms idle cleanup around a follow-up', ({ expect }) =>
		Effect.gen(function* () {
			const controls = yield* makeControls
			const session = makeBasicEffectSession()
			yield* Effect.gen(function* () {
				const sessions = yield* ClaudeSessions
				yield* sessions.executeClaudeSession({
					context: makeSessionContext(session),
					setupArtifactPaths: () => Promise.reject('unused'),
				})
				yield* Queue.take(controls.readyForInput)
				yield* TestClock.adjust('9 minutes')
				expect(yield* sessions.deliverFollowUpMessage({ sessionId: session.id, prompt: 'again' })).toBe(
					'accepted',
				)
				expect(yield* Queue.take(controls.sentPrompts)).toBe('again')
				yield* TestClock.adjust('2 minutes')
				expect(yield* Queue.size(controls.closes)).toBe(0)
				yield* Queue.offer(controls.events, resultEvent)
				yield* Queue.take(controls.readyForInput)
				yield* TestClock.adjust('10 minutes')
				yield* Queue.take(controls.closes)

				const second = makeBasicEffectSession({ id: 'effect-session-2' })
				yield* sessions.executeClaudeSession({
					context: makeSessionContext(second),
					setupArtifactPaths: () => Promise.reject('unused'),
				})
				expect(yield* sessions.stopClaudeSession({ sessionId: second.id })).toBe('stopped')
				yield* Queue.take(controls.closes)
			}).pipe(Effect.provide(makeClaudeSessionsTestLayer(controls)), Effect.scoped)
		}),
	)

	it.effect('releases lifecycle admission when a Claude run fiber cannot finish cleanup', ({ expect }) =>
		Effect.gen(function* () {
			const controls = yield* makeControls
			const stuckCloseRelease = yield* Deferred.make<void>()
			const first = makeBasicEffectSession({ id: 'stuck-session' })
			const second = makeBasicEffectSession({ id: 'replacement-session' })
			const closeSession = (sessionId: string) =>
				sessionId === first.id
					? Deferred.await(stuckCloseRelease)
					: Queue.offer(controls.closes, undefined).pipe(Effect.asVoid)

			yield* Effect.gen(function* () {
				const sessions = yield* ClaudeSessions
				yield* sessions.executeClaudeSession({
					context: makeSessionContext(first),
					setupArtifactPaths: () => Promise.reject('unused'),
				})
				yield* Queue.take(controls.readyForInput)
				const stopFiber = yield* sessions.stopClaudeSession({ sessionId: first.id }).pipe(Effect.forkChild)
				yield* Effect.yieldNow
				yield* TestClock.adjust('15 seconds')
				expect(yield* Fiber.join(stopFiber)).toBe('timed-out')

				yield* sessions.executeClaudeSession({
					context: makeSessionContext(second),
					setupArtifactPaths: () => Promise.reject('unused'),
				})
				yield* Queue.take(controls.readyForInput)
				expect(yield* sessions.stopClaudeSession({ sessionId: second.id })).toBe('stopped')
				yield* Queue.take(controls.closes)
				yield* Deferred.succeed(stuckCloseRelease, undefined)
			}).pipe(Effect.provide(makeClaudeSessionsTestLayer(controls, closeSession)), Effect.scoped)
		}),
	)

	it.effect('stops an idle session read from the SDK layer before the run termination timeout', ({ expect }) =>
		Effect.gen(function* () {
			const controls = yield* makeControls
			const harness = makeSdkShapedQuery()
			const cleanups = yield* Queue.unbounded<Readonly<Record<string, unknown>>>()
			const logger = Logger.layer([
				Logger.map(Logger.formatStructured, (output) => {
					if (output.message === 'Claude SDK session generation cleanup finished') {
						Queue.offerUnsafe(cleanups, output.annotations)
					}
				}),
			])
			const readSdkOutput: Parameters<typeof makeClaudeSessionsLive>[0] = (input) =>
				input.sdkSession.output.pipe(
					Stream.runForEach((message) =>
						message.type === 'result'
							? (input.onResult ?? Effect.void).pipe(
									Effect.andThen(Queue.offer(controls.readyForInput, undefined)),
								)
							: Effect.void,
					),
				)
			const session = makeBasicEffectSession()

			yield* Effect.gen(function* () {
				const sessions = yield* ClaudeSessions
				yield* sessions.executeClaudeSession({
					context: makeSessionContext(session),
					setupArtifactPaths: () => Promise.reject('unused'),
				})
				harness.emit(resultEvent)
				yield* Queue.take(controls.readyForInput)
				yield* Effect.promise(harness.whenWaiting)

				yield* TestClock.adjust('10 minutes')
				const cleanup = yield* Queue.take(cleanups).pipe(Effect.timeoutOption('1 second'), TestClock.withLive)

				expect(Option.map(cleanup, (annotations) => annotations.outcome)).toEqual(Option.some('stopped'))
				expect(harness.isChildAlive()).toBe(false)
				expect(harness.interrupt).toHaveBeenCalledTimes(1)
				expect(harness.close).toHaveBeenCalledTimes(1)
				expect(yield* sessions.activeSessionIds).toEqual([])
			}).pipe(
				Effect.ensuring(Effect.sync(harness.exitChild)),
				Effect.provide(
					makeClaudeSessionsLive(readSdkOutput).pipe(
						Layer.provideMerge(makeClaudeSdkLive(harness.factory)),
						Layer.provideMerge(makeLifecycleDependencies(controls)),
					),
				),
				Effect.provide(logger),
				Effect.scoped,
			)
		}),
	)

	for (const honorsAbort of [true, false] as const) {
		it.effect(
			`stops a mid-message session within the run deadline when interrupt and stream cleanup both stall (honors abort: ${honorsAbort})`,
			({ expect }) =>
				Effect.gen(function* () {
					const controls = yield* makeControls
					const harness = makeSdkShapedQuery({ interrupt: () => new Promise<void>(() => {}) })
					const handlingMessage = yield* Deferred.make<void>()
					const streamRequests = yield* Queue.unbounded<RequestInit>()
					const streamAborted = yield* Queue.unbounded<void>()
					const streamResponse = Promise.withResolvers<Response>()
					const loggedMessages: unknown[] = []
					const logger = Logger.layer([
						Logger.map(Logger.formatStructured, (output) => {
							loggedMessages.push(output.message)
						}),
					])
					const durableStreamFetch = Object.assign(
						async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
							const request = init ?? {}
							Queue.offerUnsafe(streamRequests, request)
							request.signal?.addEventListener(
								'abort',
								() => {
									Queue.offerUnsafe(streamAborted, undefined)
									if (honorsAbort) streamResponse.reject(new Error('aborted'))
								},
								{ once: true },
							)
							return streamResponse.promise
						},
						{ preconnect: () => {} },
					) satisfies typeof fetch
					const session = makeBasicEffectSession()

					yield* Effect.gen(function* () {
						const sessions = yield* ClaudeSessions
						yield* sessions.executeClaudeSession({
							context: makeSessionContext(session),
							setupArtifactPaths: () => Promise.reject('unused'),
						})

						harness.emit({
							type: 'system',
							subtype: 'init',
							session_id: 'claude-session-1',
							model: 'claude-sonnet-4-6',
							cwd: '/tmp',
						} as unknown as SDKMessage)
						harness.emit({
							type: 'stream_event',
							event: { type: 'message_start' },
						} as unknown as SDKMessage)
						harness.emit({
							type: 'stream_event',
							event: {
								type: 'content_block_start',
								index: 0,
								content_block: { type: 'text', text: '' },
							},
						} as unknown as SDKMessage)
						// Exceed the SDK batch threshold so the POST starts immediately without waiting on lingerMs.
						harness.emit({
							type: 'stream_event',
							event: {
								type: 'content_block_delta',
								index: 0,
								delta: { type: 'text_delta', text: 'x'.repeat(1024 * 1024) },
							},
						} as unknown as SDKMessage)
						const streamRequest = yield* Queue.take(streamRequests)
						harness.emit({
							type: 'assistant',
							uuid: 'assistant-1',
							parent_tool_use_id: null,
							message: { role: 'assistant', content: [{ type: 'text', text: 'hello' }] },
						} as unknown as SDKMessage)
						yield* Deferred.await(handlingMessage)

						const stopFiber = yield* sessions
							.stopClaudeSession({ sessionId: session.id, reason: 'archive' })
							.pipe(Effect.forkChild)
						yield* Effect.yieldNow
						expect(harness.interrupt).toHaveBeenCalledTimes(1)
						expect(harness.close).not.toHaveBeenCalled()

						// 1s: graceful SDK interrupt times out and forces the query closed before flush starts.
						yield* TestClock.adjust('1 second')
						expect(harness.close).toHaveBeenCalledTimes(1)
						expect(harness.isChildAlive()).toBe(false)
						expect(streamRequest.signal?.aborted).toBe(false)

						// +1s (2s total): budgeted producer flush times out and aborts the hung POST.
						yield* TestClock.adjust('1 second')
						yield* Queue.take(streamAborted)
						expect(streamRequest.signal?.aborted).toBe(true)

						// +500ms (2.5s total, strictly under the 3s run deadline): bounded detach finishes even if abort is ignored.
						if (!honorsAbort) {
							yield* TestClock.adjust('500 millis')
						}

						const outcome = yield* Fiber.join(stopFiber)
						yield* Effect.promise(harness.whenInputClosed)

						expect(outcome).toBe('stopped')
						expect(yield* sessions.activeSessionIds).toEqual([])
						expect(harness.lifecycleEvents).toEqual(['sdk-interrupt', 'sdk-close', 'stdin-eof'])
						expect(loggedMessages).not.toContain(
							'Claude session fiber did not terminate after forced SDK close',
						)
					}).pipe(
						Effect.ensuring(
							Effect.sync(() => {
								harness.exitChild()
								if (!honorsAbort) streamResponse.resolve(new Response(null, { status: 200 }))
							}),
						),
						Effect.provide(
							makeClaudeSessionsLive().pipe(
								Layer.provideMerge(makeClaudeSdkLive(harness.factory)),
								Layer.provideMerge(
									makeLifecycleDependencies(controls, {
										createConversationEvent: () =>
											Deferred.succeed(handlingMessage, undefined).pipe(
												Effect.andThen(Effect.never),
											),
										durableStreamFetch,
									}),
								),
							),
						),
						Effect.provide(logger),
						Effect.scoped,
					)
				}),
		)
	}
})

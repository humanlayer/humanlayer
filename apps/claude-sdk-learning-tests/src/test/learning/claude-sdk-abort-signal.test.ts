/**
 * Learning Test: AbortSignal in canUseTool callback
 *
 * Key findings:
 * - options.signal !== abortController.signal (different objects)
 * - Signal fires on query.interrupt(), NOT on abortController.abort()
 * - Signal is per-tool-use, each canUseTool call gets its own
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { query } from '@anthropic-ai/claude-agent-sdk'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

// The SDK spawns a claude CLI subprocess — if CLAUDECODE is set, it thinks
// it's already inside a session and exits immediately with code 1.
delete process.env.CLAUDECODE
delete process.env.CLAUDE_CODE_ENTRYPOINT

describe('Claude SDK canUseTool abort signal', () => {
	let tempDir: string

	beforeAll(async () => {
		tempDir = await mkdtemp(join(tmpdir(), 'claude-sdk-abort-signal-test-'))
		await writeFile(join(tempDir, 'existing.txt'), 'original content')
	})

	afterAll(async () => {
		await rm(tempDir, { recursive: true, force: true })
	})

	test('canUseTool IS called for Write tool in default mode', async () => {
		const canUseToolCalls: Array<{ toolName: string; aborted: boolean }> = []

		const q = query({
			prompt: `Create a file called ${tempDir}/test-write.txt with content "hello world". Use the Write tool.`,
			options: {
				cwd: tempDir,
				permissionMode: 'default',
				maxTurns: 3,
				model: 'haiku',
				canUseTool: async (toolName, input, options) => {
					canUseToolCalls.push({ toolName, aborted: options.signal.aborted })
					return { behavior: 'allow' as const, updatedInput: input }
				},
			},
		})

		for await (const _message of q) {
			// consume
		}

		const writeCall = canUseToolCalls.find((c) => c.toolName === 'Write')
		console.log(`canUseTool called for: ${canUseToolCalls.map((c) => c.toolName).join(', ')}`)
		expect(writeCall).toBeDefined()
		expect(writeCall?.aborted).toBe(false)
	})

	test('signal properties available in canUseTool options', async () => {
		let optionsSnapshot: Record<string, unknown> | null = null

		const q = query({
			prompt: `Create a file called ${tempDir}/test-options.txt with content "testing". Use the Write tool.`,
			options: {
				cwd: tempDir,
				permissionMode: 'default',
				maxTurns: 3,
				model: 'haiku',
				canUseTool: async (toolName, input, options) => {
					optionsSnapshot = {
						hasSignal: !!options.signal,
						signalAborted: options.signal.aborted,
						hasSuggestions: !!options.suggestions,
						hasToolUseID: !!options.toolUseID,
					}
					return { behavior: 'allow' as const, updatedInput: input }
				},
			},
		})

		for await (const _message of q) {
			// consume
		}

		expect(optionsSnapshot).not.toBeNull()
		expect(optionsSnapshot!.hasSignal).toBe(true)
		expect(optionsSnapshot!.hasToolUseID).toBe(true)
	})

	test('abort signal FIRES when query.interrupt() is called', async () => {
		const signalStates: Array<{ event: string; aborted: boolean }> = []
		let canUseToolPromiseResolve: (() => void) | null = null
		let canUseToolCalled = false

		const q = query({
			prompt: `Create a file called ${tempDir}/test-interrupt.txt with content "testing". Use the Write tool.`,
			options: {
				cwd: tempDir,
				permissionMode: 'default',
				maxTurns: 3,
				model: 'haiku',
				canUseTool: async (toolName, input, options) => {
					canUseToolCalled = true
					signalStates.push({ event: `${toolName}_entry`, aborted: options.signal.aborted })

					options.signal.addEventListener('abort', () => {
						signalStates.push({ event: `${toolName}_abort_event`, aborted: true })
					})

					if (toolName === 'Write') {
						await new Promise<void>((resolve) => {
							canUseToolPromiseResolve = resolve
							options.signal.addEventListener('abort', () => resolve())
						})
						signalStates.push({ event: `${toolName}_after_wait`, aborted: options.signal.aborted })
					}

					return { behavior: 'allow' as const, updatedInput: input }
				},
			},
		})

		const queryPromise = (async () => {
			try {
				for await (const _message of q) {
					// consume
				}
			} catch {
				// expected
			}
		})()

		let waited = 0
		while (!canUseToolCalled && waited < 30000) {
			await new Promise((r) => setTimeout(r, 500))
			waited += 500
		}

		if (canUseToolCalled && canUseToolPromiseResolve) {
			await q.interrupt()
			setTimeout(() => canUseToolPromiseResolve?.(), 1000)
		}

		await queryPromise

		const abortEventFired = signalStates.some((s) => s.event.includes('abort_event'))
		const afterWaitState = signalStates.find((s) => s.event.includes('after_wait'))

		console.log(`interrupt(): abortEventFired=${abortEventFired}, afterWait.aborted=${afterWaitState?.aborted}`)
		expect(abortEventFired).toBe(true)
		expect(afterWaitState?.aborted).toBe(true)
	})

	test('abort signal does NOT fire when abortController.abort() is called', async () => {
		const signalStates: Array<{ event: string; aborted: boolean }> = []
		const abortController = new AbortController()
		let canUseToolCalled = false
		let signalSameAsAbortController = false

		try {
			const q = query({
				prompt: `Create a file called ${tempDir}/test-abort.txt with content "testing". Use the Write tool.`,
				options: {
					cwd: tempDir,
					permissionMode: 'default',
					maxTurns: 3,
					model: 'haiku',
					abortController,
					canUseTool: async (toolName, input, options) => {
						canUseToolCalled = true
						signalSameAsAbortController = options.signal === abortController.signal
						signalStates.push({ event: `${toolName}_entry`, aborted: options.signal.aborted })

						options.signal.addEventListener('abort', () => {
							signalStates.push({ event: `${toolName}_abort_event`, aborted: true })
						})

						if (toolName === 'Write') {
							await new Promise<void>((resolve, reject) => {
								options.signal.addEventListener('abort', () => reject(new Error('Aborted')))
								setTimeout(() => {
									signalStates.push({
										event: `${toolName}_after_wait`,
										aborted: options.signal.aborted,
									})
									resolve()
								}, 2000)
							})
						}

						return { behavior: 'allow' as const, updatedInput: input }
					},
				},
			})

			const queryPromise = (async () => {
				try {
					for await (const _message of q) {
						// consume
					}
				} catch {
					// expected
				}
			})()

			let waited = 0
			while (!canUseToolCalled && waited < 30000) {
				await new Promise((r) => setTimeout(r, 500))
				waited += 500
			}

			if (canUseToolCalled) {
				abortController.abort('manual test abort')
			}

			await queryPromise
		} catch {
			// expected
		}

		await new Promise((r) => setTimeout(r, 500))

		const abortEventFired = signalStates.some((s) => s.event.includes('abort_event'))

		console.log(
			`abortController.abort(): signalSame=${signalSameAsAbortController}, abortEventFired=${abortEventFired}`,
		)
		expect(signalSameAsAbortController).toBe(false)
		expect(abortEventFired).toBe(false)
	})
})

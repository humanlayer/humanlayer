/**
 * Learning Test: Session management
 *
 * Key findings:
 * - session_id is available on system init message
 * - session_id is consistent across all messages in a session
 */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { query } from '@anthropic-ai/claude-agent-sdk'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

// The SDK spawns a claude CLI subprocess — if CLAUDECODE is set, it thinks
// it's already inside a session and exits immediately with code 1.
delete process.env.CLAUDECODE
delete process.env.CLAUDE_CODE_ENTRYPOINT

describe('Claude SDK session management', () => {
	let tempDir: string

	beforeAll(async () => {
		tempDir = await mkdtemp(join(tmpdir(), 'claude-sdk-session-test-'))
	})

	afterAll(async () => {
		await rm(tempDir, { recursive: true, force: true })
	})

	test('session_id is available on system init message', async () => {
		let sessionId: string | undefined
		let resultSessionId: string | undefined

		const q = query({
			prompt: 'Say "hello"',
			options: {
				cwd: tempDir,
				permissionMode: 'bypassPermissions',
				allowedTools: [],
				maxTurns: 1,
				model: 'haiku',
			},
		})

		for await (const message of q) {
			if (message.type === 'system' && message.subtype === 'init') {
				sessionId = message.session_id
			}
			if (message.type === 'result') {
				resultSessionId = message.session_id
			}
		}

		console.log(`session_id: ${sessionId}`)
		expect(sessionId).toBeDefined()
		expect(typeof sessionId).toBe('string')
		expect(sessionId!.length).toBeGreaterThan(0)
		expect(resultSessionId).toBe(sessionId)
	})

	test('session_id is consistent across all messages in a session', async () => {
		const sessionIds = new Set<string>()

		const q = query({
			prompt: 'List 3 fruits',
			options: {
				cwd: tempDir,
				permissionMode: 'bypassPermissions',
				allowedTools: [],
				maxTurns: 2,
				model: 'haiku',
			},
		})

		for await (const message of q) {
			if ('session_id' in message && message.session_id) {
				sessionIds.add(message.session_id)
			}
		}

		console.log(`Unique session_ids: ${sessionIds.size} (${[...sessionIds].join(', ')})`)
		expect(sessionIds.size).toBe(1)
	})
})

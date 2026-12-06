/**
 * Learning Test: Structured output
 *
 * Key findings:
 * - outputFormat with json_schema returns structured_output in result
 * - Zod schema can be converted to JSON schema for SDK
 * - Resume session can switch between structured and plaintext output
 */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { query } from '@anthropic-ai/claude-agent-sdk'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import z from 'zod/v4'

// The SDK spawns a claude CLI subprocess — if CLAUDECODE is set, it thinks
// it's already inside a session and exits immediately with code 1.
delete process.env.CLAUDECODE
delete process.env.CLAUDE_CODE_ENTRYPOINT

const PizzaOrderSchema = z.object({
	pizzas: z.array(
		z.object({
			size: z.string(),
			toppings: z.array(z.string()),
		}),
	),
})

const { $schema: _$schema, ...pizzaJsonSchema } = z.toJSONSchema(PizzaOrderSchema)

describe('Claude SDK structured output', () => {
	let tempDir: string

	beforeAll(async () => {
		tempDir = await mkdtemp(join(tmpdir(), 'claude-sdk-structured-test-'))
	})

	afterAll(async () => {
		await rm(tempDir, { recursive: true, force: true })
	})

	test('structured output parses pizza order correctly', async () => {
		let structuredOutput: unknown

		const q = query({
			prompt: 'I have 3 pizzas: one large pepperoni, one small veggie, one large potato and liver',
			options: {
				cwd: tempDir,
				permissionMode: 'bypassPermissions',
				allowedTools: [],
				maxTurns: 3,
				model: 'haiku',
				outputFormat: {
					type: 'json_schema',
					schema: pizzaJsonSchema,
				},
			},
		})

		for await (const message of q) {
			if (message.type === 'result' && message.subtype === 'success') {
				structuredOutput = (message as { structured_output?: unknown }).structured_output
			}
		}

		expect(structuredOutput).toBeDefined()

		const parsed = PizzaOrderSchema.parse(structuredOutput)
		console.log(`Structured output: ${parsed.pizzas.length} pizzas parsed`)
		expect(parsed.pizzas.length).toBe(3)

		for (const pizza of parsed.pizzas) {
			expect(typeof pizza.size).toBe('string')
			expect(Array.isArray(pizza.toppings)).toBe(true)
		}
	})

	test('continuation: structured output on first, plaintext on second', async () => {
		let sessionId: string | undefined
		let structuredOutput: unknown
		let plaintextResult: string | undefined

		const q1 = query({
			prompt: 'I have 3 pizzas: one large pepperoni, one small veggie, one large potato and liver',
			options: {
				cwd: tempDir,
				permissionMode: 'bypassPermissions',
				allowedTools: [],
				maxTurns: 3,
				model: 'haiku',
				outputFormat: {
					type: 'json_schema',
					schema: pizzaJsonSchema,
				},
			},
		})

		for await (const message of q1) {
			if (message.type === 'system' && message.subtype === 'init') {
				sessionId = message.session_id
			}
			if (message.type === 'result' && message.subtype === 'success') {
				structuredOutput = (message as { structured_output?: unknown }).structured_output
			}
		}

		expect(sessionId).toBeDefined()
		expect(structuredOutput).toBeDefined()

		const parsed = PizzaOrderSchema.parse(structuredOutput)
		expect(parsed.pizzas.length).toBe(3)

		const q2 = query({
			prompt: 'How many pizzas is that again?',
			options: {
				cwd: tempDir,
				resume: sessionId,
				permissionMode: 'bypassPermissions',
				allowedTools: [],
				maxTurns: 3,
				model: 'haiku',
			},
		})

		for await (const message of q2) {
			if (message.type === 'result' && message.subtype === 'success') {
				plaintextResult = message.result
			}
		}

		console.log(`Resume with plaintext: "${plaintextResult?.substring(0, 50)}..."`)
		expect(plaintextResult).toBeDefined()
		expect(plaintextResult!.toLowerCase()).toMatch(/3|three/)
	})
})

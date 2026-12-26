import { MockLanguageModelV3 } from 'ai/test'
import { afterEach, expect, it, vi } from 'vitest'

import { adaptiveModel, openRouterModel } from './adaptive-model'

afterEach(() => {
	vi.unstubAllEnvs()
	vi.unstubAllGlobals()
})

const fixture = (modelId: string, provider = 'codex-sse-vendor') =>
	new MockLanguageModelV3({
		modelId,
		provider,
		doStream: async () => ({ stream: new ReadableStream() }),
		doGenerate: async () => ({
			content: [],
			finishReason: { unified: 'stop', raw: 'stop' },
			usage: {
				inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
				outputTokens: { total: 1, text: 1, reasoning: 0 },
			},
			warnings: [],
		}),
	})

const options: Parameters<MockLanguageModelV3['doGenerate']>[0] = {
	prompt: [
		{ role: 'user', content: [{ type: 'text', text: 'Check the fixture' }] },
		{
			role: 'assistant',
			content: [
				{ type: 'reasoning', text: 'private', providerOptions: { openai: { itemId: 'private' } } },
				{ type: 'tool-call', toolCallId: 'one', toolName: 'bash', input: '{}' },
			],
		},
		{
			role: 'tool',
			content: [
				{ type: 'tool-result', toolCallId: 'one', toolName: 'bash', output: { type: 'text', value: 'failed' } },
			],
		},
	],
	tools: [{ type: 'function', name: 'bash', inputSchema: { type: 'object' } }],
	providerOptions: { openai: { reasoningEffort: 'medium', promptCacheKey: 'private' } },
	headers: { authorization: 'private' },
}

it('escalates both call paths exactly once without retrying a previous step', async () => {
	const initial = fixture('gpt-6-luna')
	const sol = fixture('gpt-6.2-sol')
	const receipt = vi.fn()
	const { model, failVerification } = adaptiveModel(initial, sol, receipt)
	await model.doStream(options)
	expect(initial.doStreamCalls).toEqual([options])
	expect(sol.doStreamCalls).toHaveLength(0)
	failVerification()
	failVerification()
	expect(model.modelId).toBe('gpt-6.2-sol')
	expect(receipt).toHaveBeenCalledTimes(1)
	await model.doGenerate(options)
	await model.doStream(options)
	expect(sol.doStreamCalls).toEqual(sol.doGenerateCalls)
	expect(sol.doGenerateCalls).toHaveLength(1)
	expect(sol.doGenerateCalls[0]?.providerOptions).toEqual({
		openai: { store: false, reasoningEffort: 'xhigh', promptCacheKey: 'private' },
	})
	expect(initial.doStreamCalls).toHaveLength(1)
	expect(initial.doGenerateCalls).toHaveLength(0)
})

it('carries tool history but drops provider metadata across vendors', async () => {
	const sol = fixture('gpt-6.2-sol')
	const route = adaptiveModel(fixture('qwen/qwen', 'openrouter.chat'), sol, vi.fn())
	route.failVerification()
	await route.model.doGenerate(options)
	expect(route.model.provider).toBe(sol.provider)
	expect(sol.doGenerateCalls[0]?.providerOptions).toEqual({ openai: { store: false, reasoningEffort: 'xhigh' } })
	expect(JSON.stringify(sol.doGenerateCalls)).not.toContain('private')
	expect(JSON.stringify(sol.doGenerateCalls)).toContain('failed')
})

it('pins the OpenRouter endpoint and policy, forwards tools, and isolates credentials', async () => {
	for (const key of Object.keys(process.env)) {
		if (/^(https?|all)_proxy$/i.test(key)) vi.stubEnv(key, undefined)
	}
	const transport = vi.fn(async (_url: string, _init: RequestInit) =>
		Response.json({
			id: 'ok',
			model: 'qwen/qwen',
			choices: [{ index: 0, message: { role: 'assistant', content: 'done' }, finish_reason: 'stop' }],
		}),
	)
	vi.stubGlobal('fetch', transport)
	const model = openRouterModel('fixture-key', 'qwen/qwen')
	await model.doGenerate(options)
	const [url, init] = transport.mock.calls[0]!
	expect(url).toBe('https://openrouter.ai/api/v1/chat/completions')
	expect(init.redirect).toBe('error')
	expect(new Headers(init.headers).get('authorization')).toBe('Bearer fixture-key')
	expect(JSON.parse(String(init.body))).toMatchObject({
		model: 'qwen/qwen',
		provider: { allow_fallbacks: false, require_parameters: true, data_collection: 'deny' },
		tools: [{ type: 'function', function: { name: 'bash' } }],
	})
	expect(String(init.body)).not.toMatch(/private|fixture-key/)
	vi.stubEnv('HTTPS_PROXY', 'https://proxy.invalid')
	await expect(model.doGenerate(options)).rejects.toThrow()
	expect(transport).toHaveBeenCalledTimes(1)
})

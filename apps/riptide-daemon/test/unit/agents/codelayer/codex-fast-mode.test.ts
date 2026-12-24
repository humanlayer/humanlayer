import { createMemoryAuthStore } from '@humanlayer/agentlayer-provider-auth'
import { createCodexSseVendorProvider } from '@humanlayer/agentlayer-provider-openai-codex'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
	vi.unstubAllGlobals()
})

// Check the serialized request: the adapter can accept fastMode but drop it during encoding.
test('Codex requests priority only for explicit Fast Mode', async () => {
	const requests: unknown[] = []
	vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
		const request = input instanceof Request ? input : new Request(input.toString(), init)
		requests.push(await request.json())
		return new Response('data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
	})
	const provider = createCodexSseVendorProvider({
		authStore: createMemoryAuthStore({ codex: { kind: 'api', apiKey: 'test' } }),
		fastMode: true, // CodeLayer's provider default, not the user's session choice.
	})
	const model = provider.languageModel('gpt-6.3-astra')
	for (const fastMode of [true, false, undefined]) {
		await model.doGenerate({
			prompt: [{ role: 'user', content: [{ type: 'text', text: 'test' }] }],
			providerOptions: { openai: fastMode === undefined ? {} : { fastMode } },
		})
	}
	expect(requests).toHaveLength(3)
	expect(requests[0]).toMatchObject({ model: 'gpt-6.3-astra', service_tier: 'priority' })
	expect(requests[1]).not.toHaveProperty('service_tier')
	expect(requests[2]).not.toHaveProperty('service_tier')
})

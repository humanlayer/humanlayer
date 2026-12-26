import { createOpenAI } from '@ai-sdk/openai'
import type { LanguageModel } from 'ai'

type Model = Extract<LanguageModel, { specificationVersion: 'v3' }>
type Options = Parameters<Model['doStream']>[0]

// Keep tool calls and results together. Provider-specific reasoning blobs and
// request headers must never be forwarded to another provider.
function portable(options: Options): Options {
	return {
		...options,
		headers: undefined,
		providerOptions: undefined,
		prompt: options.prompt.map((message) => {
			const base = { ...message, providerOptions: undefined }
			if (base.role === 'system') return base
			if (base.role === 'user') return { ...base, content: base.content.map(stripOptions) }
			if (base.role === 'tool') return { ...base, content: base.content.map(stripOptions) }
			return { ...base, content: base.content.filter((part) => part.type !== 'reasoning').map(stripOptions) }
		}),
	}
}

function stripOptions<T>(part: T) {
	return { ...part, providerOptions: undefined }
}

// Resolve at each model call. A failed check must not replay the current tool or
// interrupt the stream that requested it.
export function adaptiveModel(initial: Model, sol: Model, onEscalation: () => void) {
	let escalated = false
	const current = () => (escalated ? sol : initial)
	function request(options: Options): Options {
		if (!escalated) return options
		const sameProvider = initial.provider === sol.provider
		const input = sameProvider ? options : portable(options)
		return {
			...input,
			providerOptions: {
				openai: { ...input.providerOptions?.openai, store: false, reasoningEffort: 'xhigh' },
			},
		}
	}
	const model: Model = {
		specificationVersion: 'v3',
		get provider() {
			return current().provider
		},
		get modelId() {
			return current().modelId
		},
		get supportedUrls() {
			return current().supportedUrls
		},
		doGenerate: (options) => current().doGenerate(request(options)),
		doStream: (options) => current().doStream(request(options)),
	}
	return {
		model,
		failVerification: () => {
			if (escalated) return
			escalated = true
			onEscalation()
		},
	}
}

const endpoint = 'https://openrouter.ai/api/v1'

export function openRouterModel(apiKey: string, modelId: string): Model {
	if (!apiKey.trim() || /\s/.test(apiKey)) throw new Error('Invalid OpenRouter key')
	const chat = createOpenAI({
		name: 'openrouter',
		baseURL: endpoint,
		apiKey,
		fetch: Object.assign(
			async (url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
				if (
					(url instanceof URL ? url.href : url) !== endpoint + '/chat/completions' ||
					init?.method !== 'POST' ||
					typeof init.body !== 'string'
				)
					throw new Error('Invalid OpenRouter request')
				if (Object.keys(process.env).some((key) => /^(https?|all)_proxy$/i.test(key) && process.env[key]))
					throw new Error('OpenRouter requires a direct connection')
				const body = JSON.parse(init.body)
				return fetch(endpoint + '/chat/completions', {
					method: 'POST',
					redirect: 'error',
					credentials: 'omit',
					headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
					signal: init.signal,
					body: JSON.stringify({
						...body,
						model: modelId,
						provider: { allow_fallbacks: false, data_collection: 'deny', require_parameters: true },
					}),
				})
			},
			{ preconnect: fetch.preconnect },
		),
	}).chat(modelId)
	return {
		specificationVersion: 'v3',
		provider: chat.provider,
		modelId,
		supportedUrls: chat.supportedUrls,
		doGenerate: (options) => chat.doGenerate(portable(options)),
		doStream: (options) => chat.doStream(portable(options)),
	}
}

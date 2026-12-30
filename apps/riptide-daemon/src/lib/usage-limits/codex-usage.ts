import { CODEX_API_URL, CodexAuthStore, codexAuthenticatedClient } from '@humanlayer/fold-codex'
import { AgentUsageLimitsSchema, type UsageLimitWindow } from '@humanlayer/schemas/zod/host/usage-limits'
import { Clock, Effect, Layer, Option, Schedule, Schema } from 'effect'
import { HttpClient } from 'effect/http'

import { codexAuthLayer, customCodexBackendConfigured } from '@/effects/services/codex-auth'

import { HostUsageLimits, HostUsageLimitsLive } from './host-usage-limits'

const Window = Schema.Struct({
	used_percent: Schema.Number,
	limit_window_seconds: Schema.Number,
	reset_at: Schema.optionalKey(Schema.NullOr(Schema.Number)),
})
const Usage = Schema.Struct({
	plan_type: Schema.optionalKey(Schema.NullOr(Schema.String)),
	rate_limit: Schema.NullOr(
		Schema.Struct({
			primary_window: Schema.optionalKey(Schema.NullOr(Window)),
			secondary_window: Schema.optionalKey(Schema.NullOr(Window)),
		}),
	),
})

export function codexUsageLimits(body: unknown, now: number) {
	const usage = Schema.decodeUnknownOption(Usage)(body)
	if (Option.isNone(usage)) return undefined
	const { rate_limit, plan_type } = usage.value
	const windows: Record<string, UsageLimitWindow> = {}
	// Weekly-only plans can put the week in the primary slot.
	for (const window of [rate_limit?.primary_window, rate_limit?.secondary_window]) {
		if (!window) continue
		const seconds = window.limit_window_seconds
		const key = seconds === 7 * 86400 ? 'seven_day' : seconds === 5 * 3600 ? 'five_hour' : undefined
		if (key)
			windows[key] = {
				used_percent: window.used_percent,
				resets_at: window.reset_at == null ? null : window.reset_at * 1000,
			}
	}
	if (!Object.keys(windows).length) return undefined
	return AgentUsageLimitsSchema.safeParse({
		checked_at: now,
		available: true,
		subscription_type: plan_type ?? null,
		windows,
	}).data
}

const readUsage = Effect.gen(function* () {
	const stored = yield* (yield* CodexAuthStore).load
	if (Option.isNone(stored)) return undefined
	const client = yield* codexAuthenticatedClient(yield* HttpClient.HttpClient)
	const response = yield* client.get(new URL('/backend-api/wham/usage', CODEX_API_URL).href)
	if (response.status !== 200) {
		yield* Effect.logDebug('Codex usage unavailable', { status: response.status })
		return undefined
	}
	return codexUsageLimits(yield* response.json, yield* Clock.currentTimeMillis)
})

const refresh = Effect.fn('host_usage_limits.refresh_codex')(function* () {
	if (yield* customCodexBackendConfigured) return
	const limits = yield* HostUsageLimits
	const snapshot = yield* readUsage.pipe(Effect.provide(codexAuthLayer), Effect.timeout('10 seconds'))
	yield* limits.setCodexUsage(snapshot)
})

const CodexUsagePolling = Layer.effectDiscard(
	refresh().pipe(
		Effect.catch((error) => Effect.logDebug('Could not refresh Codex usage', error._tag)),
		Effect.repeat(Schedule.spaced('5 minutes')),
		Effect.forkScoped,
	),
)

export const HostUsageWithCodexLive = CodexUsagePolling.pipe(Layer.provideMerge(HostUsageLimitsLive))

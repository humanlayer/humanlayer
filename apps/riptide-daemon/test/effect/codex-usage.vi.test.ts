import { describe, it } from '@effect/vitest'
import { CodingAgentUsageLimitsSchema } from '@humanlayer/schemas/zod/host/usage-limits'
import { Effect } from 'effect'
import { expect } from 'vitest'

import { codexUsageLimits } from '@/lib/usage-limits/codex-usage'
import { HostUsageLimits, HostUsageLimitsLive } from '@/lib/usage-limits/host-usage-limits'

const week = { used_percent: 73, limit_window_seconds: 604800, reset_at: 1800000000 }

describe('Codex usage', () => {
	it('recognizes weekly-only plans and ignores unrelated buckets', () => {
		expect(codexUsageLimits({ rate_limit: { primary_window: week } }, 1)?.windows).toEqual({
			seven_day: { used_percent: 73, resets_at: 1800000000000 },
		})
		expect(
			codexUsageLimits({ rate_limit: null, code_review_rate_limit: { primary_window: week } }, 1),
		).toBeUndefined()
		expect(codexUsageLimits({ rate_limit: { primary_window: { ...week, used_percent: -1 } } }, 1)).toBeUndefined()
	})
	it.effect('preserves both providers across updates and clears only Codex on logout', () =>
		Effect.gen(function* () {
			const host = yield* HostUsageLimits
			yield* host.setCodexUsage(
				codexUsageLimits(
					{
						rate_limit: {
							primary_window: { used_percent: 17, limit_window_seconds: 18000 },
							secondary_window: week,
						},
					},
					1,
				),
			)
			yield* host.applyClaudeRateLimitEvent({ status: 'allowed', rateLimitType: 'seven_day', utilization: 0.42 })
			const report = CodingAgentUsageLimitsSchema.parse(yield* host.current)
			expect(report.codex?.windows).toEqual({
				five_hour: { used_percent: 17, resets_at: null },
				seven_day: { used_percent: 73, resets_at: 1800000000000 },
			})
			expect(report.claude?.windows.seven_day?.used_percent).toBe(42)
			yield* host.setCodexUsage(undefined)
			expect(yield* host.current).toEqual({ claude: report.claude })
		}).pipe(Effect.provide(HostUsageLimitsLive)),
	)
})

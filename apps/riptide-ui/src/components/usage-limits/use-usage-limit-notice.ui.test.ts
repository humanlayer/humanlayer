import type { ClaudeUsageLimits } from '@humanlayer/schemas/zod/host/usage-limits'
import { Effect, Stream } from 'effect'
import { beforeEach, describe, expect, test } from 'vitest'

import { USAGE_LIMIT_NOTICE_DISMISSED_KEY } from '@/lib/preferences'

import type { DismissedUsageWindows } from './use-usage-limit-notice.ui'
import { dismissedUsageWindowsStream, dismissUsageLimitNotice, usageLimitNoticeView } from './use-usage-limit-notice.ui'

const HOUR = 3_600_000

const fiveHourAt = (usedPercent: number, resetsAt: number): ClaudeUsageLimits => ({
	checked_at: Date.now(),
	available: true,
	subscription_type: 'max',
	windows: {
		five_hour: {
			used_percent: usedPercent,
			resets_at: resetsAt,
			status: usedPercent >= 100 ? 'rejected' : 'allowed',
		},
	},
})

const stored = (): Promise<DismissedUsageWindows> =>
	Effect.runPromise(dismissedUsageWindowsStream().pipe(Stream.take(1), Stream.runCollect)).then(
		([first]) => first ?? {},
	)

const view = (hostUsageLimits: ClaudeUsageLimits | null, dismissed: DismissedUsageWindows, isParked = false) =>
	usageLimitNoticeView({ hostUsageLimits, model: null, resolvedModel: null, isParked, suppressed: false, dismissed })

const dismiss = (shown: ReturnType<typeof view>) => {
	if (shown.windowKey !== null) {
		dismissUsageLimitNotice({ windowKey: shown.windowKey, resetsAt: shown.resetsAt, now: Date.now() })
	}
}

describe('usageLimitNoticeView', () => {
	beforeEach(() => {
		localStorage.removeItem(USAGE_LIMIT_NOTICE_DISMISSED_KEY)
	})

	test('a dismissal hides the notice for every reader of the store', async () => {
		const limits = fiveHourAt(90, Date.now() + HOUR)
		expect(view(limits, await stored()).show).toBe(true)

		dismiss(view(limits, await stored()))

		expect(view(limits, await stored()).show).toBe(false)
	})

	test('a later reset brings the notice back', async () => {
		const resetsAt = Date.now() + HOUR
		dismiss(view(fiveHourAt(90, resetsAt), await stored()))

		expect(view(fiveHourAt(95, resetsAt), await stored()).show).toBe(false)
		expect(view(fiveHourAt(90, resetsAt + 5 * HOUR), await stored()).show).toBe(true)
	})

	test('shows a parked session whose limit already reset until it is dismissed', async () => {
		const limits = fiveHourAt(100, Date.now() - HOUR)
		expect(view(limits, await stored(), true).show).toBe(true)

		dismiss(view(limits, await stored(), true))

		expect(view(limits, await stored(), true).show).toBe(false)
	})

	test('survives a reload and is shared with the React hook', async () => {
		dismiss(view(fiveHourAt(90, Date.now() + HOUR), await stored()))

		const persisted = JSON.parse(localStorage.getItem(USAGE_LIMIT_NOTICE_DISMISSED_KEY) ?? '{}')
		expect(Object.keys(persisted)).toEqual([expect.stringMatching(/^five_hour:\d+$/)])
	})

	test('shows nothing while suppressed or when no window is constrained', () => {
		const limits = fiveHourAt(90, Date.now() + HOUR)
		expect(
			usageLimitNoticeView({
				hostUsageLimits: limits,
				model: null,
				resolvedModel: null,
				isParked: false,
				suppressed: true,
				dismissed: {},
			}).show,
		).toBe(false)
		expect(view(fiveHourAt(10, Date.now() + HOUR), {}).show).toBe(false)
		expect(view(null, {}).windowKey).toBeNull()
	})

	test('the stream sees a write made by another tab', async () => {
		const seen = Effect.runPromise(dismissedUsageWindowsStream().pipe(Stream.take(2), Stream.runCollect))
		await new Promise((resolve) => setTimeout(resolve, 50))
		localStorage.setItem(USAGE_LIMIT_NOTICE_DISMISSED_KEY, JSON.stringify({ 'five_hour:1': 1 }))
		window.dispatchEvent(new StorageEvent('storage', { key: USAGE_LIMIT_NOTICE_DISMISSED_KEY }))
		expect(await seen).toEqual([{}, { 'five_hour:1': 1 }])
	})
})

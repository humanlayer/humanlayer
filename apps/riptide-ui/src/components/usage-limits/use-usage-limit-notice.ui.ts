import {
	type ClaudeUsageLimits,
	mostConstrainedUsageWindow,
	usageLimitsRelevantToModel,
} from '@humanlayer/schemas/zod/host/usage-limits'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { USAGE_LIMIT_NOTICE_DISMISSED_KEY } from '@/lib/preferences'

import { lastResetUsedUpWindow } from './usage-limit-presentation'

const PARKED_WITHOUT_WINDOW = { id: 'parked', resetsAt: null }
const DISMISSAL_RETENTION_MS = 86_400_000

/** Dismissed windows mapped to when the entry may be dropped: a day past the window's reset. */
export type DismissedUsageWindows = Record<string, number>

export function withDismissal(
	dismissed: DismissedUsageWindows,
	windowKey: string,
	resetsAt: number | null,
	now: number,
) {
	const unexpired = Object.fromEntries(Object.entries(dismissed).filter(([, expiresAt]) => expiresAt > now))
	return { ...unexpired, [windowKey]: Math.max(resetsAt ?? now, now) + DISMISSAL_RETENTION_MS }
}

export function noticeWindow(
	limits: ClaudeUsageLimits | null,
	isParked: boolean,
	now: number = Date.now(),
): { id: string; resetsAt: number | null } | undefined {
	const constrained = mostConstrainedUsageWindow(limits, now)
	if (constrained) return { id: constrained.id, resetsAt: constrained.window.resets_at }
	if (!isParked) return undefined
	return lastResetUsedUpWindow(limits, now) ?? PARKED_WITHOUT_WINDOW
}

// `useLocalStorage` (@uidotdev/usehooks) keeps JSON under the key and tells every reader with a window `storage` event; so does this, which keeps both worlds in step.
const parseDismissed = (raw: string | null): DismissedUsageWindows => {
	try {
		return raw ? JSON.parse(raw) : {}
	} catch {
		return {}
	}
}

// The dismissed windows now and after each change, from any session or tab. Declare it in a Subscription:
//   Subscription.make('usage-limit-dismissed', dismissedUsageWindowsStream().pipe(Stream.map(toMessage)))
// Hold the value in the Model as `opaque<DismissedUsageWindows>()`, initially `{}`.
export const dismissedUsageWindowsStream = (): Stream.Stream<DismissedUsageWindows> =>
	storeStream({
		subscribe: (changed) => {
			window.addEventListener('storage', changed)
			return () => window.removeEventListener('storage', changed)
		},
		read: () => window.localStorage.getItem(USAGE_LIMIT_NOTICE_DISMISSED_KEY),
	}).pipe(Stream.map(parseDismissed))

export interface UsageLimitNoticeView {
	readonly limits: ClaudeUsageLimits | null
	readonly show: boolean
	// Primitives for `dismissUsageLimitNotice`, which a Command's args can carry; null when there is no window to dismiss.
	readonly windowKey: string | null
	readonly resetsAt: number | null
}

// `useUsageLimitNotice(...)` for a `view`: the limits that matter for the model, and whether to show the notice.
// The caller keeps `dismissed` from `dismissedUsageWindowsStream` and draws the notice with `UsageLimitNotice` while `show`.
export const usageLimitNoticeView = (input: {
	readonly hostUsageLimits: ClaudeUsageLimits | null | undefined
	readonly model: string | null | undefined
	readonly resolvedModel: string | null | undefined
	readonly isParked: boolean
	readonly suppressed: boolean
	readonly dismissed: DismissedUsageWindows
}): UsageLimitNoticeView => {
	const limits = usageLimitsRelevantToModel(input.hostUsageLimits, input.resolvedModel ?? input.model)
	const usageWindow = noticeWindow(limits, input.isParked)
	const windowKey = usageWindow ? `${usageWindow.id}:${usageWindow.resetsAt ?? ''}` : null
	const isDismissed = windowKey !== null && windowKey in input.dismissed
	return {
		limits,
		show: !input.suppressed && usageWindow !== undefined && !isDismissed,
		windowKey,
		resetsAt: usageWindow?.resetsAt ?? null,
	}
}

// The hook's `onDismiss`: hides the notice for that window in every session. Call it inside a Command's `Effect.sync`, with `now` from `Clock`.
export const dismissUsageLimitNotice = (input: {
	readonly windowKey: string
	readonly resetsAt: number | null
	readonly now: number
}) => {
	const next = withDismissal(
		parseDismissed(window.localStorage.getItem(USAGE_LIMIT_NOTICE_DISMISSED_KEY)),
		input.windowKey,
		input.resetsAt,
		input.now,
	)
	const stringified = JSON.stringify(next)
	window.localStorage.setItem(USAGE_LIMIT_NOTICE_DISMISSED_KEY, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key: USAGE_LIMIT_NOTICE_DISMISSED_KEY, newValue: stringified }))
}

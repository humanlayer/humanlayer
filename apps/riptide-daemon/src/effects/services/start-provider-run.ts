import { Effect } from 'effect'

import type { SessionContext } from '@/agents/shared/run-session'

import type { DaemonApi } from './daemon-api/daemon-api.service'

/** After installing provider controls, confirm claim ownership immediately before sending the prompt. */
export function startProviderRun(
	api: typeof DaemonApi.Service,
	sessionId: string,
	attempt: NonNullable<SessionContext['runAttempt']>,
) {
	return Effect.gen(function* () {
		const result = yield* api.updateSession({ sessionId, runStart: { ...attempt, probe: false } })
		if (result.runClaim === 'started') return true
		yield* api.updateSession({ sessionId, runRelease: { ...attempt, claimed: true } })
		return false
	})
}

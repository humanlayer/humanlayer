import { Effect, Stream } from 'effect'

import { getCodelayerProviderForLaunch } from '@/lib/auto-advance'
import type { CodingAgentSetupHost } from '@/lib/coding-agent-setup'

import { type AgentType, useSettingsStore } from './stores/settingsStore'
import { guardCodingAgentSetup } from './use-coding-agent-setup-guard.ui'
import { codingAgentSetupHostStream } from './use-coding-agent-setup-host.ui'
import { effectiveHostStream } from './use-effective-host.ui'

// `useCodelayerSetupGuard(commit)` as a Stream and a Command body. Keep the stream's value in the Model
// (`opaque<CodingAgentSetupHost | null>()`, initially null):
//   Subscription.make('codelayer-setup-host', codelayerSetupHostStream().pipe(Stream.map(ChangedSetupHost)))
// and run `onCodelayerAgentChange({ next, setupHost, commit })` when the picker changes. The default provider and the
// fold setting are read when it runs, which is what the hook's callback saw after its last render.

// `useCodingAgentSetupHost(useEffectiveHost().hostId)`.
export const codelayerSetupHostStream = (): Stream.Stream<CodingAgentSetupHost | null> =>
	effectiveHostStream().pipe(
		Stream.map(({ hostId }) => hostId),
		Stream.changes,
		Stream.switchMap((hostId) => codingAgentSetupHostStream(hostId)),
	)

// The hook's `onAgentChange`. `commit` runs at once for other agents and when no setup is needed; otherwise the setup
// dialog calls it later.
export const onCodelayerAgentChange = (input: {
	readonly next: AgentType
	readonly setupHost: CodingAgentSetupHost | null
	readonly commit: (agent: AgentType) => void
}): Effect.Effect<void> => {
	const { next, setupHost, commit } = input
	if (next !== 'codelayer' && next !== 'fold') {
		return Effect.sync(() => commit(next))
	}
	return Effect.suspend(() => {
		const { defaultCodelayerProvider, useFoldCodingAgent } = useSettingsStore.getState()
		return guardCodingAgentSetup({
			agent: next,
			provider: getCodelayerProviderForLaunch(defaultCodelayerProvider, useFoldCodingAgent),
			host: setupHost,
			onContinue: () => commit(next),
		})
	})
}

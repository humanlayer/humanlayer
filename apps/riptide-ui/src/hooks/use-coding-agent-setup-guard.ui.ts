import type { SelectableModelProvider } from '@humanlayer/schemas/model-provider'
import { Effect } from 'effect'

import {
	getCodingAgentSetupTarget,
	isCodingAgentSetupAcknowledged,
	type CodingAgentSetupHost,
} from '@/lib/coding-agent-setup'

import { useCodingAgentSetupStore } from './stores/codingAgentSetupStore'
import { useSettingsStore } from './stores/settingsStore'
import { codingAgentAuthService } from './use-coding-agent-auth.ui'

export interface CodingAgentSetupGuardInput {
	readonly agent: 'codelayer' | 'fold'
	readonly provider: SelectableModelProvider
	readonly host: CodingAgentSetupHost | null
	readonly onContinue: () => void
	readonly onCancel?: () => void
}

// `useCodingAgentSetupGuard().guardSetup(input)`, for a Command body. It reads the acknowledgements and the sign-in
// state when it runs, which is what the hook's callback saw after its last render. `onContinue` runs at once when
// no setup is needed, otherwise the setup dialog (driven by `useCodingAgentSetupStore`) calls it or `onCancel` later.
export const guardCodingAgentSetup = (input: CodingAgentSetupGuardInput): Effect.Effect<void> =>
	Effect.sync(() => {
		const acknowledgements = useSettingsStore.getState().codingAgentSetupAcknowledgements
		const auth = codingAgentAuthService()
		const target = getCodingAgentSetupTarget(input)
		if (
			!target ||
			isCodingAgentSetupAcknowledged(acknowledgements, target) ||
			(target.variant.signInProvider !== null &&
				auth.getState(target.host, target.variant.signInProvider, target.variant.agent) !== 'unknown')
		) {
			input.onContinue()
			return
		}
		useCodingAgentSetupStore.getState().open({ target, onContinue: input.onContinue, onCancel: input.onCancel })
	})

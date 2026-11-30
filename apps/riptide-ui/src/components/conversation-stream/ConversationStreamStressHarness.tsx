import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ConversationStreamStressHarness as ConversationStreamStressHarnessUi } from './ConversationStreamStressHarness.ui'
import type { StressScenario } from './mock-data'

type HarnessVariant = 'virtualized' | 'virtualized-sidebar' | 'virtualized-no-measure'

export interface ConversationStreamStressHarnessProps {
	scenario?: StressScenario
	variant?: HarnessVariant
	eventCount?: number
	largeContentBytes?: number
	subAgentEventCount?: number
	initiallyExpandGroups?: boolean
	overscan?: number
}

export function ConversationStreamStressHarness({
	scenario,
	variant,
	eventCount,
	largeContentBytes,
	subAgentEventCount,
	initiallyExpandGroups,
	overscan,
}: ConversationStreamStressHarnessProps) {
	// The port seeds its generated conversation in `init`, so a change to any of these starts a fresh island.
	const islandKey = [
		scenario,
		eventCount,
		largeContentBytes,
		subAgentEventCount,
		initiallyExpandGroups,
		variant,
		overscan,
	].join(':')

	return (
		<Island
			component={ConversationStreamStressHarnessUi}
			islandKey={`stress-harness:${islandKey}`}
			props={{
				scenario,
				variant,
				eventCount,
				largeContentBytes,
				subAgentEventCount,
				initiallyExpandGroups,
				overscan,
			}}
		/>
	)
}

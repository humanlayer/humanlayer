import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ShipActionsEvents, ShipActions as ShipActionsUi } from '@/minimalist/components/ShipActions.ui'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * Commit, push and open a PR. Each button sends the agent a plain message, so
 * git runs on the host under the usual approvals and the transcript shows it.
 */
export function ShipActions({ sessionId }: { sessionId: string }) {
	const { showToast } = useUi()
	return (
		<Island
			component={ShipActionsUi}
			props={{ sessionId }}
			onEmit={(event) => ShipActionsEvents.match(event, { RequestedToast: ({ text }) => showToast(text) })}
		/>
	)
}

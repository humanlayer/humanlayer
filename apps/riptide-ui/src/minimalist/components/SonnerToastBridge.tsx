import { Island } from '@humanlayer/ui/effect-ui/Island'

import { SonnerToastBridge as SonnerToastBridgeUi } from '@/minimalist/components/SonnerToastBridge.ui'
import { useUi } from '@/minimalist/lib/ui-state'

export function SonnerToastBridge() {
	const { showToast } = useUi()
	return (
		<Island
			component={SonnerToastBridgeUi}
			props={{}}
			onEmit={(event) => showToast(event.text, event.action ?? undefined)}
		/>
	)
}

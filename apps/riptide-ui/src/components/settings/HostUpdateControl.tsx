import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { HostUpdateState } from '@/lib/host-update'

import { HostUpdateControl as HostUpdateControlUi, HostUpdateControlEvents } from './HostUpdateControl.ui'

type HostUpdateControlProps = {
	updateState: HostUpdateState
	updatable: boolean
	targetDaemonVersion: string | null
	updateError: string | null
	installCommand: string
	isRequesting: boolean
	activeSessionCount: number
	oldSelfUpdater: boolean
	onRequestUpdate: () => void
}

export function HostUpdateControl({
	updateState,
	updatable,
	targetDaemonVersion,
	updateError,
	installCommand,
	isRequesting,
	activeSessionCount,
	oldSelfUpdater,
	onRequestUpdate,
}: HostUpdateControlProps) {
	return (
		<Island
			component={HostUpdateControlUi}
			props={{
				updateState,
				updatable,
				targetDaemonVersion,
				updateError,
				installCommand,
				isRequesting,
				activeSessionCount,
				oldSelfUpdater,
			}}
			onEmit={(event) => HostUpdateControlEvents.match(event, { RequestedUpdate: () => onRequestUpdate() })}
		/>
	)
}

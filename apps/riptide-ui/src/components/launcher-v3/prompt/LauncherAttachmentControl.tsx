import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { LauncherAttachmentControlProps } from './launcher-attachment-types'
import {
	LauncherAttachmentControl as LauncherAttachmentControlUi,
	LauncherAttachmentControlEvents,
} from './LauncherAttachmentControl.ui'

/** The tray control for adding file and ticket context. */
export function LauncherAttachmentControl({
	ticket,
	integrations,
	providerShortcuts,
	disabled = false,
	onAddTicket,
	onConnectIntegration,
	onAddFiles,
}: LauncherAttachmentControlProps) {
	return (
		<Island
			component={LauncherAttachmentControlUi}
			props={{ ticket, integrations, providerShortcuts, disabled }}
			onEmit={(event) =>
				LauncherAttachmentControlEvents.match(event, {
					RequestedAddTicket: ({ provider }) => onAddTicket(provider),
					RequestedConnectIntegration: ({ provider }) => onConnectIntegration(provider),
					RequestedAddFiles: ({ files }) => onAddFiles([...files]),
				})
			}
		/>
	)
}

import { Island } from '@humanlayer/ui/effect-ui/Island'
import { toast } from 'sonner'

import { CodeLayerToastButtons } from '@/components/CodeLayerToastButtons'
import { DismissableToastTitle } from '@/components/DismissableToastTitle'
import { useUpdate } from '@/hooks/use-update'

import { UpdateCheckHandler as UpdateCheckHandlerUi, UpdateCheckHandlerEvents } from './UpdateCheckHandler.ui'

const updateToastId = (version: string) => `update-available-${version}`

// The global toaster outlives the handler that shows it, and sonner draws React nodes: the port calls these.
export function showUpdateAvailableToast({ version, onViewUpdate }: { version: string; onViewUpdate: () => void }) {
	const toastId = updateToastId(version)

	toast(
		<DismissableToastTitle
			title="Update Available"
			titleClassName="font-bold text-[var(--terminal-info)]"
			description={`Version ${version}`}
			onDismiss={() => toast.dismiss(toastId)}
		/>,
		{
			id: toastId,
			duration: 8000,
			action: (
				<CodeLayerToastButtons
					action={{
						label: 'View Update',
						onClick: () => {
							toast.dismiss(toastId)
							onViewUpdate()
						},
					}}
					variant="info"
					toastId={toastId}
				/>
			),
		},
	)
}

export function dismissUpdateAvailableToast(version: string) {
	toast.dismiss(updateToastId(version))
}

// Each notification is scoped to the provider and update version whose modal its action can actually open.
export function UpdateCheckHandler() {
	const { update, urgency, setUpdateModalOpen } = useUpdate()

	return (
		<Island
			component={UpdateCheckHandlerUi}
			props={{ version: update?.version ?? null, urgency }}
			onEmit={(event) =>
				UpdateCheckHandlerEvents.match(event, {
					RequestedOpenUpdateModal: () => setUpdateModalOpen(true),
				})
			}
		/>
	)
}

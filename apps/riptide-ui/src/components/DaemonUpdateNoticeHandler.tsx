import { Island } from '@humanlayer/ui/effect-ui/Island'
import { toast } from 'sonner'

import { CodeLayerToastButtons } from '@/components/CodeLayerToastButtons'
import { DismissableToastTitle } from '@/components/DismissableToastTitle'

import { DaemonUpdateNoticeHandler as DaemonUpdateNoticeHandlerUi } from './DaemonUpdateNoticeHandler.ui'

// The global toaster outlives the handler that shows it, and sonner draws React nodes: the port calls this.
export function showDaemonUpdateToast({
	toastId,
	description,
	canUpdateAll,
	onUpdateAll,
	onViewSettings,
}: {
	toastId: string
	description: string
	canUpdateAll: boolean
	onUpdateAll: () => void
	onViewSettings: () => void
}) {
	toast(
		<DismissableToastTitle
			title="Daemons out of date"
			titleClassName="font-bold text-[var(--terminal-warning)]"
			description={description}
			onDismiss={() => toast.dismiss(toastId)}
		/>,
		{
			id: toastId,
			duration: 8000,
			action: canUpdateAll ? (
				<CodeLayerToastButtons
					action={{ label: 'Update all', onClick: onUpdateAll }}
					cancel={{ label: 'View', onClick: onViewSettings }}
					variant="warning"
					toastId={toastId}
				/>
			) : (
				<CodeLayerToastButtons
					action={{ label: 'View', onClick: onViewSettings }}
					variant="warning"
					toastId={toastId}
				/>
			),
		},
	)
}

// Draws nothing: the port decides when to show the toast.
export function DaemonUpdateNoticeHandler() {
	return <Island component={DaemonUpdateNoticeHandlerUi} props={{}} />
}

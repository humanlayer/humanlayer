import { Island } from '@humanlayer/ui/effect-ui/Island'
import { toast } from 'sonner'

import { type UndoActionType, useUndoStore } from '@/hooks/stores/undoStore'

import { UndoToastAction, UndoToastTitle } from './undoToast.ui'

interface ShowUndoToastOptions {
	type: UndoActionType
	entityId: string
	title: string
	description: string
	onUndo: () => void | Promise<void>
}

export function showUndoToast({ type, entityId, title, description, onUndo }: ShowUndoToastOptions): string {
	const undoId = `${type}:${entityId}:${Date.now()}`
	const toastId = undoId

	const titleElement = (
		<Island
			component={UndoToastTitle}
			props={{ title, description }}
			onEmit={() => {
				toast.dismiss(toastId)
				useUndoStore.getState().removeUndo(undoId)
			}}
			islandKey={`undo-toast-title:${toastId}`}
		/>
	)

	toast(titleElement, {
		id: toastId,
		duration: 5000,
		action: (
			<Island
				component={UndoToastAction}
				props={{ toastId }}
				onEmit={() => {
					// Click handler is a fallback — the flash effect in UndoNotificationHandler
					// handles the primary path. This handles direct button clicks without flash.
					const entry = useUndoStore.getState().undoStack.find((e) => e.undoId === undoId)
					if (entry) {
						void entry.onUndo()
						toast.dismiss(toastId)
						useUndoStore.getState().removeUndo(undoId)
					}
				}}
				islandKey={`undo-toast-action:${toastId}`}
			/>
		),
	})

	useUndoStore.getState().pushUndo({ type, undoId, entityId, toastId, title, description, onUndo }, 5000)

	return undoId
}

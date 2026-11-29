import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useState } from 'react'
import { createPortal } from 'react-dom'

import { useMountEffect } from '@/hooks/useMountEffect'

import { DiffFeedbackDelivery as DiffFeedbackDeliveryUi, DiffFeedbackDeliveryEvents } from './DiffFeedbackDelivery.ui'
import { diffFeedbackDeliveryTraySlotId } from './tray-slot'
import type { DiffFeedbackDeliveryModel } from './use-diff-feedback-delivery'

// The tray slot is an element of the composer's React tree, so the portal stays here until the composer is ported.
export function DiffFeedbackDelivery({ sessionId, model }: { sessionId: string; model: DiffFeedbackDeliveryModel }) {
	const [trayTarget, setTrayTarget] = useState<HTMLElement | null>(null)
	useMountEffect(() => {
		const syncTarget = () => setTrayTarget(document.getElementById(diffFeedbackDeliveryTraySlotId(sessionId)))
		syncTarget()
		const observer = new MutationObserver(syncTarget)
		observer.observe(document.body, { childList: true, subtree: true })
		return () => observer.disconnect()
	})

	if (!trayTarget || model.count === 0) return null
	return createPortal(
		<Island
			component={DiffFeedbackDeliveryUi}
			props={{
				capability: model.capability,
				mode: model.mode,
				count: model.count,
				pending: model.pending,
				error: model.error,
				canResolveSentComments: model.resolveSentComments !== null,
			}}
			islandKey={`diff-feedback-delivery-${sessionId}`}
			onEmit={(event) =>
				DiffFeedbackDeliveryEvents.match(event, {
					RequestedCopyAll: () => model.copyAll(),
					RequestedDeliverAll: ({ mode }) => model.deliverAll(mode),
					RequestedMode: ({ mode }) => model.setMode(mode),
					RequestedResolveSentComments: () => model.resolveSentComments?.(),
				})
			}
		/>,
		trayTarget,
	)
}

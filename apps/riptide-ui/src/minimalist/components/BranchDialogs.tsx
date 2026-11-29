import type { Session } from '@humanlayer/db/tables/sessions'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { ModelOption } from '@/minimalist/lib/models'

import { ForkDialog as ForkDialogPort, HandoffDialog as HandoffDialogPort } from './BranchDialogs.ui'

// Fork and hand-off both start a new session from this one's conversation, then open it once it syncs.

/** Rewrites one of your messages and starts a new session from there; both keep the same files. */
export function ForkDialog({
	session,
	from,
	onClose,
}: {
	session: Session
	from: { id: string; text: string }
	onClose: () => void
}) {
	return (
		<Island
			component={ForkDialogPort}
			props={{ session, from: { id: from.id, text: from.text } }}
			// The dialog has one event, RequestedClose.
			onEmit={() => onClose()}
		/>
	)
}

/** Moves the conversation to the other agent in a new session of the same task. This one stays as it is. */
export function HandoffDialog({
	session,
	model,
	onClose,
}: {
	session: Session
	model: ModelOption
	onClose: () => void
}) {
	return (
		<Island
			component={HandoffDialogPort}
			props={{ session, model }}
			// The dialog has one event, RequestedClose.
			onEmit={() => onClose()}
		/>
	)
}

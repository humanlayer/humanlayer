import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Match } from 'effect'

import { GuestCommentIdentityDialog as GuestCommentIdentityDialogUi } from './GuestCommentIdentityDialog.ui'

export function GuestCommentIdentityDialog({
	open,
	onSubmit,
	onBack,
}: {
	open: boolean
	onSubmit: (identity: { guestName: string; guestEmail?: string }) => void
	onBack: () => void
}) {
	return (
		<Island
			component={GuestCommentIdentityDialogUi}
			props={{ open }}
			onEmit={(event) =>
				Match.value(event).pipe(
					Match.tags({
						Submitted: ({ guestName, guestEmail }) => onSubmit({ guestName, guestEmail }),
						RequestedBack: () => onBack(),
					}),
					Match.exhaustive,
				)
			}
		/>
	)
}

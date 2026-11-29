import type { CreateAdminInvitationInputSchema } from '@humanlayer/riptide-api-contract/api/auth/admin/invitations-create'
import type { z } from 'zod/v4'

import { Island } from '../effect-ui/Island'
import { InvitationForm as InvitationFormUi } from './InvitationForm.ui'

export type CreateInvitationInput = z.output<typeof CreateAdminInvitationInputSchema>

export interface InvitationFormProps {
	defaultEmail?: string
	isPending: boolean
	errorMessage?: string | null
	upgradeRequiredMessage?: string | null
	isUpgradePending?: boolean
	onUpgrade?: () => void
	onSubmit: (input: CreateInvitationInput) => void
}

export function InvitationForm({
	defaultEmail,
	isPending,
	errorMessage,
	upgradeRequiredMessage,
	isUpgradePending = false,
	onUpgrade,
	onSubmit,
}: InvitationFormProps) {
	return (
		<Island
			component={InvitationFormUi}
			props={{
				defaultEmail,
				isPending,
				errorMessage,
				upgradeRequiredMessage,
				isUpgradePending,
				canUpgrade: onUpgrade !== undefined,
			}}
			onEmit={(event) => {
				if (event._tag === 'RequestedUpgrade') {
					onUpgrade?.()
				} else {
					onSubmit({ email: event.email, roleSlug: event.roleSlug, expiresInDays: event.expiresInDays })
				}
			}}
			islandKey="invitation-form"
		/>
	)
}

import type { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { CircleCheck } from 'lucide'

import type { EmailCapability } from '@/lib/integration-capabilities'

// Pure settings block that says whether this deployment can send email. It has no controls: email is set up by
// whoever runs the deployment, not per organization. `EmailIntegrationCard(h, { email })`.
export const EmailIntegrationCard = <Msg>(h: Html.H<Msg>, input: { readonly email: EmailCapability }) => {
	const { email } = input
	return h.div
		.class('space-y-3')
		.children(
			h.div
				.class('flex items-center gap-2')
				.children(
					Label(h, { class: 'text-sm font-medium' }).children('Email'),
					email.configured
						? Badge(h, { class: 'gap-1' }).children(
								Icon(h, 'CheckCircle2', CircleCheck, { class: 'size-3' }),
								' Configured',
							)
						: Badge(h, { variant: 'outline' }).children('Not set up'),
				),
			email.configured
				? h.p
						.class('text-sm text-muted-foreground')
						.children(
							'Invites and notifications are sent from ',
							h.span.class('font-medium text-foreground').children(email.fromAddress),
							'.',
						)
				: h.p
						.class('text-sm text-muted-foreground')
						.children(
							'Email is not set up on this deployment. Invites and notifications will not be sent until your administrator adds email credentials.',
						),
		)
}

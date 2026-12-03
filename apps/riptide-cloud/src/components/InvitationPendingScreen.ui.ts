import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { MailCheck } from 'lucide'

import type { ArtifactInfoInaccessible } from '@/components/RequestAccessScreen.ui'

import { ArtifactSummary } from './RequestAccessLoggedIn.ui'

// The screen after an invitation went out: `InvitationPendingScreen(h, { lookup })`.
export const InvitationPendingScreen = <Msg>(h: Html.H<Msg>, input: { readonly lookup: ArtifactInfoInaccessible }) =>
	h.div.class('flex min-h-full items-center justify-center p-6').children(
		Card(h, { class: 'w-full max-w-md border-border bg-background p-8 text-center shadow-none' }).children(
			Icon(h, 'MailCheck', MailCheck, { class: 'mx-auto mb-4 h-12 w-12 text-muted-foreground' }),
			h.h2.class('mb-2 font-mono uppercase tracking-wider').children('Check Your Email'),
			h.p
				.class('mb-6 text-sm leading-relaxed text-muted-foreground')
				.children(
					`You've been invited to ${input.lookup.organizationName}. Accept the invitation from your inbox to view this artifact.`,
				),

			ArtifactSummary(h, { lookup: input.lookup }),

			Button(h, {
				variant: 'outline',
				class: 'w-full uppercase tracking-wider',
				element: h.a.attr('href', '/auth/signin'),
			}).children('Sign in'),
		),
	)

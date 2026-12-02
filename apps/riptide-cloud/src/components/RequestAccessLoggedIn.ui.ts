import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { CompanyLogo } from '@humanlayer/ui/components/company-logo.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Building2, Lock } from 'lucide'

import {
	accessRequestCardClass,
	accessRequestDescriptionClass,
	accessRequestFooterClass,
	accessRequestGhostButtonClass,
	accessRequestHeadingClass,
	accessRequestMonoStyle,
	accessRequestPrimaryButtonClass,
	accessRequestShellClass,
} from '@/components/RequestAccessLoggedIn'
import type { ArtifactInfoInaccessible } from '@/components/RequestAccessScreen'

// The organization chip under the heading.
export const ArtifactSummary = <Msg>(h: Html.H<Msg>, input: { readonly lookup: ArtifactInfoInaccessible }) =>
	h.div
		.class('mb-4 flex items-center gap-2 border border-[#45475a] bg-[#313244] p-3 text-left leading-tight')
		.children(
			h.div
				.class('flex size-6 shrink-0 items-center justify-center')
				.children(
					input.lookup.domain
						? CompanyLogo(h, { domain: input.lookup.domain, class: 'size-6 rounded-sm' })
						: Icon(h, 'Building2', Building2, { class: 'size-5 text-[#a6adc8]' }),
				),
			h.div.class('truncate text-[12px] font-medium text-[#cdd6f4]').children(input.lookup.organizationName),
		)

// `RequestAccessLoggedIn(h, { lookup, email, isSubmitting?, errorMessage?, onRequestAccess: () => msg })`.
export const RequestAccessLoggedIn = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly lookup: ArtifactInfoInaccessible
		readonly email: string
		readonly isSubmitting?: boolean | undefined
		readonly errorMessage?: string | null | undefined
		readonly onRequestAccess: () => NoInfer<Msg> | undefined
	},
) => {
	const isSubmitting = input.isSubmitting ?? false
	return h.div
		.class(accessRequestShellClass)
		.style(accessRequestMonoStyle)
		.children(
			Card(h, { class: accessRequestCardClass }).children(
				Icon(h, 'Lock', Lock, { class: 'mx-auto mb-3 h-12 w-12 text-[#a6adc8]' }),
				h.h2.class(accessRequestHeadingClass).children('Access Required'),
				h.p
					.class(accessRequestDescriptionClass)
					.children('You need to join this organization to view this artifact.'),

				ArtifactSummary(h, { lookup: input.lookup }),

				Button(h, { class: `mt-2 ${accessRequestPrimaryButtonClass}` })
					.disabled(isSubmitting)
					.on('click', () => input.onRequestAccess())
					.children(isSubmitting ? 'Requesting...' : 'Request Access'),
				Button(h, {
					variant: 'ghost',
					class: `mt-6 ${accessRequestGhostButtonClass}`,
					element: h.a.attr('href', '/'),
				}).children('Back to Home'),
				h.div.class(accessRequestFooterClass).children(`Logged in as ${input.email}`),
				input.errorMessage ? h.p.class('mt-3 text-[12px] text-destructive').children(input.errorMessage) : null,
			),
		)
}

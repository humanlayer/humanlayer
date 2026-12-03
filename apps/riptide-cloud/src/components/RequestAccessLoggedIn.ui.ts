import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { CompanyLogo } from '@humanlayer/ui/components/company-logo.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Building2, Lock } from 'lucide'

import type { ArtifactInfoInaccessible } from '@/components/RequestAccessScreen.ui'

export const accessRequestShellClass = 'flex min-h-full items-center justify-center bg-[#1e1e2e] p-6'
export const accessRequestCardClass =
	'w-full max-w-[400px] gap-0 rounded-none border border-[#45475a] bg-[#1e1e2e] p-8 text-center text-[#cdd6f4] shadow-none'
export const accessRequestMonoStyle = { fontFamily: '"IBM Plex Mono", Consolas, monospace' }
export const accessRequestHeadingClass =
	'mb-2 text-[14px] font-semibold uppercase leading-none tracking-[0.1em] text-[#cdd6f4]'
export const accessRequestDescriptionClass = 'mb-4 text-[12px] leading-[1.5] text-[#a6adc8]'
export const accessRequestPrimaryButtonClass =
	'h-auto min-h-0 w-full rounded-none border border-[#cba6f7] !bg-[rgba(203,166,247,0.2)] px-4 py-2 text-[12px] uppercase tracking-[0.05em] !text-[#cba6f7] hover:!bg-[#cba6f7] hover:!text-[#1e1e2e] disabled:cursor-not-allowed disabled:opacity-50'
export const accessRequestGhostButtonClass =
	'h-auto min-h-0 rounded-none !bg-transparent px-4 py-1 text-[12px] !text-[#a6adc8] hover:!bg-transparent hover:!text-[#cdd6f4]'
export const accessRequestSecondaryButtonClass =
	'h-auto min-h-0 w-full rounded-none border border-[#45475a] !bg-transparent px-4 py-2 text-[12px] uppercase tracking-[0.05em] !text-[#a6adc8] hover:!bg-[#313244] hover:border-[#a6adc8] hover:!text-[#cdd6f4] disabled:cursor-not-allowed disabled:opacity-50'
export const accessRequestFooterClass = 'mt-7 border-t border-[#45475a] pt-3 text-[11px] text-[#a6adc8]'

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

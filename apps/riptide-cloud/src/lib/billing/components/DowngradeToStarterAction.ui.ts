import type { Html } from '@effect/ui/html'
import type { StarterDowngradeEligibility } from '@humanlayer/ui/components/billing/types'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger } from '@humanlayer/ui/components/tooltip.ui'

// `DowngradeToStarterAction(h, { eligibility, isPending, onDowngrade: () => msg })`. With a `disabledReason` the button sits in a tooltip: its owner is a headless child, so give a second one under one parent its own `key`.
export const DowngradeToStarterAction = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly eligibility: StarterDowngradeEligibility
		readonly isPending: boolean
		readonly onDowngrade: () => NoInfer<Msg>
	},
) => {
	const { eligibility, isPending, onDowngrade } = input
	const button = Button(h, { variant: 'outline' })
		.disabled(!eligibility.isEligible || isPending)
		.on('click', () => onDowngrade())
		.children(isPending ? 'Downgrading...' : 'Downgrade to Starter')
	if (!eligibility.disabledReason) {
		return button
	}
	const disabledReason = eligibility.disabledReason
	return Tooltip(h, {
		key: input.key,
		props: { side: 'top', align: 'start' },
		view: (tooltip) =>
			TooltipSpanTrigger(tooltip, h.span.class('inline-flex cursor-not-allowed')).children(
				button,
				TooltipContent(h, tooltip, { class: 'max-w-80', children: [disabledReason] }),
			),
	})
}

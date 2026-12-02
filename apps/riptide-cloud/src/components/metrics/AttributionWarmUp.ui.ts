import type { Html } from '@effect/ui/html'
import { Card } from '@humanlayer/ui/components/card.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { format } from 'date-fns'
import { Hourglass } from 'lucide'

// What the commit-denominated cards show before attribution can denominate anything. `coverageStart` null means nothing
// has been attributed yet (no date to name); a date means attribution began but no whole bucket has closed.
// `AttributionWarmUp(h, { coverageStart, unlocksOn, historyDays })`.
export const AttributionWarmUp = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly coverageStart: Date | null
		readonly unlocksOn: Date | null
		readonly historyDays: number
	},
) => {
	const { coverageStart, unlocksOn, historyDays } = input

	// No first attributed commit means no date to promise anything against, so this branch says what is missing.
	if (coverageStart === null) {
		return Card(h, { class: 'flex flex-col items-center gap-3 p-10 text-center' }).children(
			Icon(h, 'Hourglass', Hourglass, { class: 'size-6 text-muted-foreground' }),
			h.h2.class('text-lg font-medium').children('Waiting for the first attributed commit'),
			h.p
				.class('max-w-prose text-sm text-muted-foreground')
				.children(
					'Commit tracking is on, but no commit has been attributed to an agent yet. Token spend was already being recorded before tracking was switched on, so a cost per commit now would divide months of spend by nothing.',
				),
			h.p
				.class('max-w-prose text-sm text-muted-foreground')
				.children(
					`These charts fill in from the first agent commit in a tracked repository, and widen day by day up to ${historyDays} days as coverage accrues. Spend is still being collected in the meantime, and every chart that does not need a commit still shows it.`,
				),
		)
	}

	return Card(h, { class: 'flex flex-col items-center gap-3 p-10 text-center' }).children(
		Icon(h, 'Hourglass', Hourglass, { class: 'size-6 text-muted-foreground' }),
		h.h2.class('text-lg font-medium').children('Collecting your first full bucket'),
		h.p
			.class('max-w-prose text-sm text-muted-foreground')
			.children(
				`Attribution started on ${format(coverageStart, 'MMMM do')}. Token spend was already being recorded before then, so comparing the two now would divide months of spend by hours of output.`,
			),
		h.p
			.class('max-w-prose text-sm text-muted-foreground')
			.children(
				'The dashboard opens ',
				unlocksOn
					? h.span.class('text-foreground').children(`on ${format(unlocksOn, 'MMMM do')}`)
					: 'as soon as a whole day of output has been attributed',
				`, and widens day by day up to ${historyDays} days as coverage accrues. Nothing is being lost in the meantime — commits and spend are both being collected.`,
			),
	)
}

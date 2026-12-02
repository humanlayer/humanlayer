import type { Html } from '@effect/ui/html'
import { presetRange } from '@humanlayer/riptide-api-contract/api/metrics/range'
import { Card } from '@humanlayer/ui/components/card.ui'
import { ChartLoadingState } from '@humanlayer/ui/components/charts/chart-states.ui'
import { ToggleGroup, ToggleGroupItem, ToggleGroupRoot } from '@humanlayer/ui/components/toggle-group.ui'

import { activePreset, type MetricsBucket, type MetricsRange, type RangeBounds, todayKey, WEEK_PRESETS } from './range'
import { RangeBrush } from './RangeBrush.ui'

// The page's one time control: presets, a bucket toggle, and the brush. A preset whose range reaches back past the
// attribution floor is disabled rather than clamped. Both groups are keyed 'bucket' and 'preset': draw one per view.
// `RangeControls(h, { range, bounds, overview, onRangeChange: (range) => Msg, onBucketChange: (bucket) => Msg })`.
export const RangeControls = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly range: MetricsRange
		readonly bounds: RangeBounds
		readonly overview:
			| {
					readonly days: ReadonlyArray<{ date: string; costUsd: number }>
					readonly attributionStartDate: string | null
			  }
			| undefined
		readonly onRangeChange: (range: MetricsRange) => Msg
		readonly onBucketChange: (bucket: MetricsBucket) => Msg
	},
) => {
	const { range, bounds, overview } = input
	const today = todayKey()
	const preset = activePreset(range, today)
	const presetItems = WEEK_PRESETS.map((weeks) => ({
		value: String(weeks),
		disabled: !bounds.availablePresets.includes(weeks),
	}))
	if (preset === null) {
		presetItems.push({ value: 'custom', disabled: false })
	}

	return Card(h, { class: 'gap-4 p-4' }).children(
		h.div.class('flex flex-wrap items-center justify-between gap-3').children(
			h.div.class('flex items-center gap-2').children(
				h.span.class('text-xs text-muted-foreground').children('Bucket'),
				ToggleGroup(h, {
					key: 'bucket',
					props: {
						type: 'single',
						value: range.bucket,
						items: [{ value: 'week' }, { value: 'day' }],
					},
					onEmit: {
						Toggled: ({ value }) => {
							const bucket = value[0]
							return bucket === 'week' || bucket === 'day' ? input.onBucketChange(bucket) : undefined
						},
					},
					view: (toggleGroup) =>
						ToggleGroupRoot(h, toggleGroup)
							.attr('aria-label', 'Bucket size')
							.children(
								ToggleGroupItem(h, toggleGroup, { value: 'week' })
									.attr('aria-label', 'Weekly buckets')
									.children('Weekly'),
								ToggleGroupItem(h, toggleGroup, { value: 'day' })
									.attr('aria-label', 'Daily buckets')
									.children('Daily'),
							),
				}),
			),
			ToggleGroup(h, {
				key: 'preset',
				props: {
					type: 'single',
					value: preset === null ? 'custom' : String(preset),
					items: presetItems,
				},
				onEmit: {
					// 'custom' is a display state, not a command: there is no range it could mean.
					Toggled: ({ value }) => {
						const weeks = WEEK_PRESETS.find((entry) => String(entry) === value[0])
						return weeks === undefined
							? undefined
							: input.onRangeChange(presetRange(weeks, today, range.bucket))
					},
				},
				view: (toggleGroup) =>
					ToggleGroupRoot(h, toggleGroup)
						.attr('aria-label', 'Range preset')
						.children(
							// Present only while a dragged selection is active, so the control never shows a fourth option nobody can reach.
							...WEEK_PRESETS.map((weeks) =>
								ToggleGroupItem(h, toggleGroup, { value: String(weeks) })
									.key(String(weeks))
									.attr('aria-label', `Last ${weeks} weeks`)
									.children(`${weeks} weeks`),
							),
							preset === null
								? ToggleGroupItem(h, toggleGroup, { value: 'custom' })
										.key('custom')
										.attr('aria-label', 'Custom range')
										.children('Custom')
								: undefined,
						),
			}),
		),
		overview
			? RangeBrush(h, {
					key: 'brush',
					props: {
						days: overview.days,
						range,
						bounds,
						attributionStartDate: overview.attributionStartDate,
					},
					onEmit: { RequestedChangeRange: ({ range: next }) => input.onRangeChange(next) },
				})
			: ChartLoadingState(h),
	)
}

import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { FakeMacTrafficLights } from '../../dev/FakeMacTrafficLights.ui'
import { HostMeter, HostPressureNotice, HostStatBar } from '../HostStatsMeters.ui'

export const HostStatsVariant = Schema.Literals(['meters', 'stat-bars', 'notices', 'traffic-lights'])

export const HostStatsDemo = Html.component({
	name: 'HostStatsPairDemo',
	props: Schema.Struct({ variant: HostStatsVariant }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		switch (h.props.variant) {
			case 'meters':
				return h.div
					.class('flex flex-col gap-2')
					.children(
						HostMeter(h, { label: 'cpu', pct: 23, level: 'ok' }),
						HostMeter(h, { label: 'mem', pct: 71, level: 'warn' }),
						HostMeter(h, { label: 'disk', pct: 140, level: 'crit', class: 'w-full' }),
						HostMeter(h, { label: 'cpu', pct: 40, level: 'ok', showLabel: false }),
					)
			case 'stat-bars':
				return h.div.class('flex w-72 flex-col gap-4').children(
					HostStatBar(h, { label: 'cpu', value: '23%', pct: 23, level: 'ok' }),
					HostStatBar(h, {
						label: 'memory',
						value: '71%',
						pct: 71,
						level: 'warn',
						selfPct: 18,
						sub: '11.4 of 16.0 GB',
						spark: [10, 30, 55, 80, 95, 60],
						sparkCriticalAt: 90,
					}),
					HostStatBar(h, {
						label: 'disk',
						value: '97%',
						pct: 97,
						level: 'crit',
						sub: '12 GB free',
						class: 'mt-2',
					}),
				)
			case 'notices':
				return h.div.class('w-96').children(
					HostPressureNotice(h, { title: 'Host is low on memory', detail: '71% of memory used' }),
					HostPressureNotice(h, {
						title: 'Host is out of memory',
						detail: '97% of memory used',
						level: 'crit',
						actions: [
							h.button
								.attr('type', 'button')
								.class('h-6 border px-2 text-[10px]')
								.children('Use another host'),
							h.button.attr('type', 'button').class('h-6 border px-2 text-[10px]').children('Dismiss'),
						],
					}),
				)
			case 'traffic-lights':
				return h.div.class('relative h-16 w-64').children(FakeMacTrafficLights(h))
		}
	},
})

import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { HostPressureBadge } from '../HostPressureBadge.ui'
import { HostTopProcesses } from '../HostTopProcesses.ui'
import { MEM_TOTAL_BYTES, PRESSURE_CRIT, PRESSURE_OK, PRESSURE_WARN, PROCESS_GROUPS } from './host-pressure.fixtures'

export const HostPressureVariant = Schema.Literals([
	'badge-ok',
	'badge-warn',
	'badge-crit',
	'badge-open',
	'processes',
	'processes-empty',
])

export const HostPressureDemo = Html.component({
	name: 'HostPressurePairDemo',
	props: Schema.Struct({ variant: HostPressureVariant }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		switch (h.props.variant) {
			case 'badge-ok':
				return HostPressureBadge(h, { props: { hostName: 'work-laptop', pressure: PRESSURE_OK } })
			case 'badge-warn':
				return HostPressureBadge(h, { props: { hostName: 'work-laptop', pressure: PRESSURE_WARN } })
			case 'badge-crit':
				return HostPressureBadge(h, { props: { hostName: 'work-laptop', pressure: PRESSURE_CRIT } })
			case 'badge-open':
				return HostPressureBadge(h, { props: { hostName: 'work-laptop', pressure: PRESSURE_CRIT, open: true } })
			case 'processes':
				return HostTopProcesses(h, { props: { groups: PROCESS_GROUPS, memTotalBytes: MEM_TOTAL_BYTES } })
			case 'processes-empty':
				return HostTopProcesses(h, { props: { groups: [], memTotalBytes: MEM_TOTAL_BYTES } })
		}
	},
})

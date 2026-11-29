import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { HostActiveSessions } from '../HostActiveSessions.ui'

const sessions = [
	{ id: 'session-one', title: 'Fix the flaky sync test' },
	{
		id: 'session-two',
		title: 'A very long session title that needs to be truncated by the link so the list stays on one line',
	},
]

export const HostActiveSessionsDemo = Html.component({
	name: 'HostActiveSessionsPairDemo',
	props: Schema.Struct({ variant: Schema.Literals(['none', 'unreported', 'listed', 'partly-listed']) }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		switch (h.props.variant) {
			case 'none':
				return HostActiveSessions(h, { props: { sessionCount: 0, sessions } })
			case 'unreported':
				return HostActiveSessions(h, { props: { sessionCount: 3 } })
			case 'listed':
				return HostActiveSessions(h, { props: { sessionCount: 2, sessions } })
			case 'partly-listed':
				return HostActiveSessions(h, { props: { sessionCount: 5, sessions } })
		}
	},
})

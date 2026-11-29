import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import type { HostView } from '@/minimalist/lib/data'

import { HostIcon } from '../LaunchMenus.ui'

// SAFETY: a story: the icon reads only the distribution.
const cliHost: HostView = { host: { distribution: 'cli' } } as never

// `HostIcon` is a view function, so a component hosts it here: a CLI host, then the desktop app (no host).
export const HostIconDemo = Html.component({
	name: 'HostIconDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) => h.div.children(HostIcon(h, { host: cliHost }), HostIcon(h, { host: null })),
})

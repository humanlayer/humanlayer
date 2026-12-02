import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

// The `/artifacts` layout: the router's `<Outlet />` goes in the `outlet` slot.
export const ArtifactsRoute = Html.component({
	name: 'ArtifactsRoute',
	model: Schema.Struct({}),
	message: Schema.Never,
	slots: ['outlet'],
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => h.div.class('h-full overflow-auto').children(h.slots.outlet),
})

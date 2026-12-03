import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

// The `/tasks` layout: a scrolling box around the matched child route, drawn in the `outlet` slot.
export const TasksRoute = Html.component({
	name: 'TasksRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	slots: ['outlet'],
	restore: false,
}).make({
	init: () => ({}),
	update: {},
	view: (h) => h.div.class('h-full overflow-auto').children(h.slots.outlet),
})

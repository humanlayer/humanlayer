import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { MobileSessionRow } from '../MobileSessionRow.ui'
import { MobileTaskRow } from '../MobileTaskRow.ui'
import { SESSION_ROWS, TASK_ROWS } from './mobile-rows.pair.config'

const DemoMessage = UiSchema.TaggedEnum({ Interacted: {} })

export const MobileSessionRowsPairDemo = Html.component({
	name: 'MobileSessionRowsPairDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { Interacted: ($) => $.model },
	view: (h) =>
		h.div.class('bg-background').children(
			SESSION_ROWS.map((row, index) =>
				MobileSessionRow(h, row)
					.key(String(index))
					.on('click', () => DemoMessage.Interacted()),
			),
		),
})

export const MobileTaskRowsPairDemo = Html.component({
	name: 'MobileTaskRowsPairDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { Interacted: ($) => $.model },
	view: (h) =>
		h.div.class('bg-background').children(
			TASK_ROWS.map((row, index) =>
				MobileTaskRow(h, row)
					.key(String(index))
					.on('click', () => DemoMessage.Interacted()),
			),
		),
})

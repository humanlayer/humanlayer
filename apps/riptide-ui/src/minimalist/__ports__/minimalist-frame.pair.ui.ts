import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { UpdateProvider } from '@/hooks/use-update.ui'

import { MinimalistFrame } from '../MinimalistFrame.ui'

// The port of the frame under the update state the root owns, drawing the same page as the React story.
export const MinimalistFramePairDemo = Html.component({
	name: 'MinimalistFramePairDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		UpdateProvider(h, {
			props: {},
			view: () =>
				MinimalistFrame(h, {
					props: {},
					slots: {
						children: h.main
							.class('main')
							.children(h.div.class('titlebar').children(h.span.class('title').children('Frame'))),
					},
				}),
		}),
})

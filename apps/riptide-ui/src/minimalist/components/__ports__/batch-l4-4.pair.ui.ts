import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { UpdateProvider } from '@/hooks/use-update.ui'
import { UiProvider } from '@/minimalist/lib/ui-state.ui'

import { AppShell } from '../AppShell.ui'
import { MinimalistTaskPage } from '../TaskPage.ui'

export const TaskPagePairDemo = Html.component({
	name: 'TaskPagePairDemo',
	props: Schema.Struct({ taskId: Schema.String, sessionId: Schema.optional(Schema.String) }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		UiProvider(h, {
			props: {},
			view: () => MinimalistTaskPage(h, { props: { taskId: h.props.taskId, sessionId: h.props.sessionId } }),
		}),
})

export const AppShellPairDemo = Html.component({
	name: 'AppShellPairDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		UiProvider(h, {
			props: {},
			view: () =>
				UpdateProvider(h, {
					props: {},
					view: () =>
						AppShell(h, {
							props: {},
							slots: {
								children: h.main
									.class('main')
									.children(h.div.class('titlebar').children(h.span.class('title').children('Page'))),
							},
						}),
				}),
		}),
})

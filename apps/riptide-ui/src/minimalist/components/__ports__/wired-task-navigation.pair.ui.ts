import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { UiProvider } from '@/minimalist/lib/ui-state.ui'

import { WiredTaskNavigation } from '../WiredTaskNavigation.ui'

export const WiredTaskNavigationPairDemo = Html.component({
	name: 'WiredTaskNavigationPairDemo',
	props: Schema.Struct({ taskId: Schema.String, sessionId: Schema.optional(Schema.String) }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		UiProvider(h, {
			props: {},
			view: () => WiredTaskNavigation(h, { props: { taskId: h.props.taskId, sessionId: h.props.sessionId } }),
		}),
})

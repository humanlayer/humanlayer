import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { SentryErrorFallback } from '../SentryErrorBoundary.ui'

const DemoMessage = UiSchema.TaggedEnum({ ClickedReset: {} })

export const SentryFallbackPairDemo = Html.component({
	name: 'SentryFallbackPairDemo',
	props: Schema.Struct({
		variant: Schema.Literals(['default', 'session-detail', 'response-editor', 'markdown', 'artifact']),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { ClickedReset: ($) => $.model },
	view: (h) =>
		SentryErrorFallback(h, {
			variant: h.props.variant,
			error: new Error('Boom: cannot read properties of undefined'),
			onReset: DemoMessage.ClickedReset(),
			hasRefreshHandler: true,
		}),
})

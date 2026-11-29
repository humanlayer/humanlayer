import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { LauncherProgressOperation, LauncherProgressRecovery } from '../progress/LauncherProgress'
import { LauncherProgress } from '../progress/LauncherProgress.ui'

const DemoMessage = UiSchema.TaggedEnum({ ClickedRetry: {}, ClickedSkip: {}, ClickedReset: {} })

export const LauncherProgressDemo = Html.component({
	name: 'LauncherProgressDemo',
	props: Schema.Struct({
		operations: opaque<readonly LauncherProgressOperation[]>(),
		recovery: opaque<LauncherProgressRecovery | null>(),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedRetry: ($) => $.model,
		ClickedSkip: ($) => $.model,
		ClickedReset: ($) => $.model,
	},
	view: (h) =>
		LauncherProgress(h, {
			operations: h.props.operations,
			recovery: h.props.recovery,
			onRetry: DemoMessage.ClickedRetry(),
			onSkip: DemoMessage.ClickedSkip(),
			onReset: DemoMessage.ClickedReset(),
		}) ?? h.div.class('contents'),
})

import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { MobileSessionDetailPage } from '../MobileSessionDetailPage.ui'
import { MESSAGE_EVENTS, PENDING_EVENTS, QUEUED, TOOL_RESULTS } from './session-detail.pair.config'

const DemoMessage = UiSchema.TaggedEnum({ Interacted: {} })

export const MobileSessionDetailPagePairDemo = Html.component({
	name: 'MobileSessionDetailPagePairDemo',
	props: Schema.Struct({ name: Schema.Literals(['empty', 'messages', 'pending', 'queued']) }),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { Interacted: ($) => $.model },
	view: (h) => {
		const name = h.props.name
		const events = {
			empty: [],
			messages: MESSAGE_EVENTS,
			pending: PENDING_EVENTS,
			queued: MESSAGE_EVENTS,
		}[name]
		return MobileSessionDetailPage(h, {
			sessionId: 'session-1',
			sessionTitle: 'Fix authentication bug',
			sessionHostName: name === 'messages' ? 'dex-macbook' : undefined,
			workingDir: name === 'messages' ? '/Users/dex/workspaces/syncopate' : undefined,
			onBack: DemoMessage.Interacted(),
			events,
			toolResultsByKey: TOOL_RESULTS,
			onApprove: () => DemoMessage.Interacted(),
			onDeny: () => DemoMessage.Interacted(),
			onApproveWithSuggestions: () => DemoMessage.Interacted(),
			onCancelDeny: DemoMessage.Interacted(),
			queuedMessages: name === 'queued' ? QUEUED : undefined,
			onQueuedSendNow: () => DemoMessage.Interacted(),
			onQueuedRemove: () => DemoMessage.Interacted(),
			composer: [h.div.class('shrink-0 border-t border-border px-4 py-3 text-xs').children('Composer')],
		})
	},
})

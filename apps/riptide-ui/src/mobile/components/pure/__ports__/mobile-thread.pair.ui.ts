import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { MobileCommentThread } from '../MobileCommentThread.ui'
import { MobileThinkingRow } from '../MobileThinkingRow.ui'
import {
	REPLIES,
	ROOT_COMMENT,
	THINKING_EVENT,
	USER_LOOKUP,
	thinkingCase,
	threadCase,
} from './mobile-thread.pair.config'
import type { ThinkingCaseName, ThreadCaseName } from './mobile-thread.pair.config'

const ThinkingDemoMessage = UiSchema.TaggedEnum({ ToggledThinking: {} })

export const MobileThinkingRowPairDemo = Html.component({
	name: 'MobileThinkingRowPairDemo',
	props: Schema.Struct({ name: Schema.Literals(['collapsed', 'expanded', 'streaming']) }),
	model: Schema.Struct({ toggled: Schema.Boolean }),
	message: ThinkingDemoMessage,
}).make({
	init: () => ({ toggled: false }),
	update: { ToggledThinking: ($) => $.evolve({ toggled: (toggled) => !toggled }) },
	view: (h, model) => {
		const config = thinkingCase(h.props.name satisfies ThinkingCaseName)
		return MobileThinkingRow(h, {
			event: THINKING_EVENT,
			durationSeconds: config.durationSeconds,
			isStreaming: config.isStreaming,
			isExpanded: model.toggled ? !config.isExpanded : config.isExpanded,
			onToggleExpand: ThinkingDemoMessage.ToggledThinking(),
		})
	},
})

const ThreadDemoMessage = UiSchema.TaggedEnum({ Interacted: {} })

export const MobileCommentThreadPairDemo = Html.component({
	name: 'MobileCommentThreadPairDemo',
	props: Schema.Struct({
		name: Schema.Literals(['own', 'other', 'anchored', 'outdated']),
	}),
	model: Schema.Struct({}),
	message: ThreadDemoMessage,
}).make({
	init: () => ({}),
	update: { Interacted: ($) => $.model },
	view: (h) => {
		const config = threadCase(h.props.name satisfies ThreadCaseName)
		const interacted = () => ThreadDemoMessage.Interacted()
		const actionLabels = config.actionLabels ?? []
		return h.div.class('bg-background px-4 py-2').children(
			MobileCommentThread(h, {
				props: {
					rootComment: { ...ROOT_COMMENT, is_resolved: config.resolved === true },
					replies: REPLIES,
					currentUserId: config.currentUserId,
					userLookup: USER_LOOKUP,
					showAnchorContext: config.showAnchorContext,
					canJumpToBlock: config.canJumpToBlock,
					anchorText: config.anchorText,
					anchorStatus: config.anchorStatus,
					isUnread: config.isUnread,
					hasActions: actionLabels.length > 0,
				},
				onEmit: {
					Replied: interacted,
					Edited: interacted,
					Deleted: interacted,
					RequestedJumpToBlock: interacted,
				},
				slots: {
					actions: actionLabels.map((label) =>
						h.button
							.key(label)
							.attr('type', 'button')
							.class('text-xs text-muted-foreground')
							.on('click', interacted)
							.children(label),
					),
				},
			}),
		)
	},
})

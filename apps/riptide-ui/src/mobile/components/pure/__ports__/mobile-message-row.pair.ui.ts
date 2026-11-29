import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { MobileMessageRow } from '../MobileMessageRow.ui'
import { MESSAGE_ROW_CASES, messageRowCase } from './mobile-message-row.pair.config'
import type { MessageRowCaseName } from './mobile-message-row.pair.config'

const MessageRowDemoMessage = UiSchema.TaggedEnum({ ToggledRow: {}, ClickedControl: {} })

export const MobileMessageRowPairDemo = Html.component({
	name: 'MobileMessageRowPairDemo',
	props: Schema.Struct({ name: Schema.Literals(MESSAGE_ROW_CASES) }),
	model: Schema.Struct({ toggled: Schema.Boolean }),
	message: MessageRowDemoMessage,
}).make({
	init: () => ({ toggled: false }),
	update: {
		ToggledRow: ($) => $.evolve({ toggled: (toggled) => !toggled }),
		ClickedControl: ($) => $.model,
	},
	view: (h, model) => {
		const config = messageRowCase(h.props.name satisfies MessageRowCaseName)
		const clicked = () => MessageRowDemoMessage.ClickedControl()
		return MobileMessageRow(h, {
			key: config.event.id,
			event: config.event,
			toolResult: config.toolResult,
			isExpanded: model.toggled ? !config.expanded : config.expanded,
			showSenderName: config.showSenderName,
			approvalActionsHidden: config.approvalActionsHidden,
			isApproving: config.isApproving,
			isDenying: config.isDenying,
			onToggleExpand: MessageRowDemoMessage.ToggledRow(),
			onApprove: clicked,
			onDeny: clicked,
			onApproveWithSuggestions: clicked,
			onCancelDeny: MessageRowDemoMessage.ClickedControl(),
		})
	},
})

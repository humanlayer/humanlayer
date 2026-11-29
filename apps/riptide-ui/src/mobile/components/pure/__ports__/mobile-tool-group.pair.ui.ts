import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { MobileToolGroup } from '../MobileToolGroup.ui'
import { TOOL_GROUP_CASES, toolGroupCase } from './mobile-tool-group.pair.config'

const ToolGroupDemoMessage = UiSchema.TaggedEnum({
	ToggledGroup: {},
	ToggledRow: { eventId: Schema.String },
	ClickedControl: {},
})

export const MobileToolGroupPairDemo = Html.component({
	name: 'MobileToolGroupPairDemo',
	props: Schema.Struct({ name: Schema.Literals(TOOL_GROUP_CASES) }),
	model: Schema.Struct({ toggledGroup: Schema.Boolean, expandedEventIds: Schema.Array(Schema.String) }),
	message: ToolGroupDemoMessage,
}).make({
	init: () => ({ toggledGroup: false, expandedEventIds: [] }),
	update: {
		ToggledGroup: ($) => $.evolve({ toggledGroup: (toggled) => !toggled }),
		ToggledRow: ($, { eventId }) =>
			$.evolve({
				expandedEventIds: (ids) =>
					ids.includes(eventId) ? ids.filter((id) => id !== eventId) : [...ids, eventId],
			}),
		ClickedControl: ($) => $.model,
	},
	view: (h, model) => {
		const config = toolGroupCase(h.props.name)
		const clicked = () => ToolGroupDemoMessage.ClickedControl()
		return MobileToolGroup(h, {
			events: config.events,
			collapsed: model.toggledGroup ? !config.collapsed : config.collapsed,
			onToggleCollapsed: ToolGroupDemoMessage.ToggledGroup(),
			expandedEventIds: new Set(model.expandedEventIds),
			onToggleExpand: (eventId) => ToolGroupDemoMessage.ToggledRow({ eventId }),
			approvalActionsHidden: config.approvalActionsHidden,
			approvingApprovalId: config.approvingApprovalId,
			denyingApprovalId: config.denyingApprovalId,
			onApprove: clicked,
			onDeny: clicked,
			onApproveWithSuggestions: clicked,
			onCancelDeny: ToolGroupDemoMessage.ClickedControl(),
		})
	},
})

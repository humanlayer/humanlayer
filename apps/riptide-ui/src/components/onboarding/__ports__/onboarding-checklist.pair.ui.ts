import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { OnboardingChecklist } from '../OnboardingChecklist.ui'

const DemoMessage = UiSchema.TaggedEnum({ RequestedCreateTask: {}, RequestedCreateWorkflowTask: {} })

// The checklist, drawn through the port, with the custom "create task" action in its slot when asked.
export const OnboardingChecklistDemo = Html.component({
	name: 'OnboardingChecklistDemo',
	props: Schema.Struct({ deviceSetupOnly: Schema.Boolean, customAction: Schema.Boolean }),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { RequestedCreateTask: ($) => $.model, RequestedCreateWorkflowTask: ($) => $.model },
	view: (h) =>
		OnboardingChecklist(h, {
			props: { deviceSetupOnly: h.props.deviceSetupOnly, hasCreateTaskAction: h.props.customAction },
			onEmit: {
				RequestedCreateTask: () => DemoMessage.RequestedCreateTask(),
				RequestedCreateWorkflowTask: () => DemoMessage.RequestedCreateWorkflowTask(),
			},
			slots: {
				createTaskAction: h.props.customAction
					? h.button.attr('type', 'button').children('Custom create action')
					: undefined,
			},
		}),
})

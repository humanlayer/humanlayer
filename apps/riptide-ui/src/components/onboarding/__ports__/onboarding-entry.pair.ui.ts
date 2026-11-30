import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { OnboardingEmptyState } from '../OnboardingEmptyState.ui'
import { SidebarOnboarding } from '../SidebarOnboarding.ui'

const DemoMessage = UiSchema.TaggedEnum({ RequestedCreateTask: {}, RequestedCreateWorkflowTask: {} })

// The empty state of the tasks page, drawn through the port: a view function, so a demo component calls it.
export const OnboardingEmptyStateDemo = Html.component({
	name: 'OnboardingEmptyStateDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: DemoMessage,
	restore: false,
}).make({
	init: () => ({}),
	update: { RequestedCreateTask: ($) => $.model, RequestedCreateWorkflowTask: ($) => $.model },
	view: (h) =>
		OnboardingEmptyState(h, {
			onCreateTask: () => DemoMessage.RequestedCreateTask(),
			onCreateWorkflowTask: () => DemoMessage.RequestedCreateWorkflowTask(),
		}),
})

// The sidebar card, drawn through the port.
export const SidebarOnboardingDemo = Html.component({
	name: 'SidebarOnboardingDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: DemoMessage,
	restore: false,
}).make({
	init: () => ({}),
	update: { RequestedCreateTask: ($) => $.model, RequestedCreateWorkflowTask: ($) => $.model },
	view: (h) =>
		SidebarOnboarding(h, {
			props: {},
			onEmit: {
				RequestedCreateTask: () => DemoMessage.RequestedCreateTask(),
				RequestedCreateWorkflowTask: () => DemoMessage.RequestedCreateWorkflowTask(),
			},
		}),
})

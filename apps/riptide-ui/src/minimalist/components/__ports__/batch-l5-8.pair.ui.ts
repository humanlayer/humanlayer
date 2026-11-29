import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { UiProvider } from '@/minimalist/lib/ui-state.ui'

import { PullRequestsPage } from '../PullRequestsPage.ui'
import { WorkspaceSetup } from '../WorkspaceSetup.ui'

const PullRequestsPageDemoMessage = UiSchema.TaggedEnum({ RequestedToastPage: { text: Schema.String } })

export const PullRequestsPagePairDemo = Html.component({
	name: 'PullRequestsPagePairDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: PullRequestsPageDemoMessage,
}).make({
	init: () => ({}),
	update: { RequestedToastPage: ($) => $.model },
	view: (h) =>
		PullRequestsPage(h, {
			props: {},
			onEmit: { RequestedToast: ({ text }) => PullRequestsPageDemoMessage.RequestedToastPage({ text }) },
		}),
})

export const WorkspaceSetupPairDemo = Html.component({
	name: 'WorkspaceSetupPairDemo',
	props: Schema.Struct({ taskId: Schema.String, waitingForWorkspace: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		UiProvider(h, {
			props: {},
			view: () =>
				h.div.children(
					WorkspaceSetup(h, {
						props: { taskId: h.props.taskId, waitingForWorkspace: h.props.waitingForWorkspace },
					}),
				),
		}),
})

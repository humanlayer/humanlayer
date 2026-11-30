import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { SidebarSession } from '@humanlayer/ui/components/sidebar/types'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { SidebarProject } from '../derive-project-sidebar'
import { ProjectSidebarExtras, ProjectSidebarReadNotice } from '../ProjectSidebarExtras.ui'

const DemoMessage = UiSchema.TaggedEnum({ ClickedRetry: {} })

// The extras drawn through the port, the way the project sidebar's ported parent draws them: the parent spreads the two
// siblings into its own children, so this parent is a `contents` box that adds no layout of its own.
export const ProjectSidebarExtrasDemo = Html.component({
	name: 'ProjectSidebarExtrasDemo',
	props: Schema.Struct({
		standaloneSessions: Schema.Array(opaque<SidebarSession>()),
		emptyProjects: Schema.Array(opaque<SidebarProject>()),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
	restore: false,
}).make({
	init: () => ({}),
	update: { ClickedRetry: ($) => $.model },
	view: (h) =>
		h.div.class('contents').children(
			ProjectSidebarExtras(h, {
				standaloneSessions: h.props.standaloneSessions,
				emptyProjects: h.props.emptyProjects,
			}),
		),
})

export const ProjectSidebarReadNoticeDemo = Html.component({
	name: 'ProjectSidebarReadNoticeDemo',
	props: Schema.Struct({
		error: Schema.Boolean,
		ready: Schema.Boolean,
		projectsPending: Schema.Boolean,
		workspaceError: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
	restore: false,
}).make({
	init: () => ({}),
	update: { ClickedRetry: ($) => $.model },
	view: (h) =>
		h.div.class('contents').children(
			ProjectSidebarReadNotice(h, {
				error: h.props.error,
				ready: h.props.ready,
				projectsPending: h.props.projectsPending,
				workspaceError: h.props.workspaceError,
				retry: DemoMessage.ClickedRetry(),
			}),
		),
})

import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { ProjectSidebarStore } from '@/hooks/stores/projectSidebarStore'

import type { ProjectSidebarGroup as Group } from '../derive-project-sidebar'
import { ProjectSidebarGroup } from '../ProjectSidebarGroup.ui'

const DemoMessage = UiSchema.TaggedEnum({ RequestedToggle: {} })

// The group drawn through the port, the way the project sidebar's ported parent draws it.
export const ProjectSidebarGroupDemo = Html.component({
	name: 'ProjectSidebarGroupDemo',
	props: Schema.Struct({
		group: opaque<Group>(),
		store: opaque<ProjectSidebarStore>(),
		open: Schema.Boolean,
		projectIds: Schema.Array(Schema.String),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
	restore: false,
}).make({
	init: () => ({}),
	update: { RequestedToggle: ($) => $.model },
	view: (h) =>
		ProjectSidebarGroup(h, {
			key: h.props.group.id,
			props: {
				group: h.props.group,
				store: h.props.store,
				open: h.props.open,
				projectIds: h.props.projectIds,
			},
			onEmit: { RequestedToggle: () => DemoMessage.RequestedToggle() },
		}),
})

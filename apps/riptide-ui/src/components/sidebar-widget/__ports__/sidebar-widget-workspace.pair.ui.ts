import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { SidebarWidgetWorkspace } from '../SidebarWidgetWorkspace.ui'
import { workspaceHosts } from './sidebar-widget-workspace.fixtures'

const Message = UiSchema.TaggedEnum({ CopiedNode: {} })

export const SidebarWidgetWorkspaceDemo = Html.component({
	name: 'SidebarWidgetWorkspacePairDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	update: { CopiedNode: ($) => $.model },
	view: (h) =>
		SidebarWidgetWorkspace(h, {
			hosts: workspaceHosts,
			membersMap: new Map(),
			currentUser: null,
			onCopyNode: () => Message.CopiedNode(),
		}),
})

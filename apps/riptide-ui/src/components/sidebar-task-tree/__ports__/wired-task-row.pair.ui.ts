import { Html } from '@effect/ui/html'
import type { SidebarTask } from '@humanlayer/ui/components/sidebar/types'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { GitBranch } from 'lucide'

import { WiredTaskRow } from '../WiredTaskRow.ui'

// Draws the port the way the sidebar's ported parent will: the leading icon goes in its slot.
export const WiredTaskRowDemo = Html.component({
	name: 'WiredTaskRowDemo',
	props: Schema.Struct({
		task: opaque<SidebarTask>(),
		projectTree: Schema.Boolean,
		withIcon: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.ul.class('flex flex-col').children(
			WiredTaskRow(h, {
				key: h.props.task.id,
				props: { task: h.props.task, projectTree: h.props.projectTree, hasLeadingIcon: h.props.withIcon },
				slots: {
					leadingIcon: h.props.withIcon
						? Icon(h, 'GitBranch', GitBranch, { class: 'size-3 shrink-0 text-muted-foreground' }).attr(
								'aria-hidden',
								'true',
							)
						: undefined,
				},
			}),
		),
})

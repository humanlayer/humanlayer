import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactContextMenu } from '../ArtifactContextMenu.ui'

// What a consumer of `ArtifactContextMenu` does: it passes the row's own button as the slot.
export const ArtifactContextMenuDemo = Html.component({
	name: 'ArtifactContextMenuDemo',
	props: Schema.Struct({ artifactId: Schema.optional(Schema.String), canDelete: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		ArtifactContextMenu(h, {
			props: {
				artifactId: h.props.artifactId,
				taskId: 'task-1',
				fileName: 'design-notes.md',
				filePath: '.humanlayer/tasks/demo/design-notes.md',
				canDelete: h.props.canDelete,
			},
			slots: {
				children: h.button
					.attr('type', 'button')
					.class('w-full truncate px-2 py-1 text-left text-sm')
					.children('design-notes.md'),
			},
		}),
})

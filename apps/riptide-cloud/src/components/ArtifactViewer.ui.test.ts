import { UiSchema } from '@effect/ui'
import { Html, HtmlServer } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { expect, it } from 'vitest'

import { ArtifactViewer } from './ArtifactViewer.ui'

const Message = UiSchema.TaggedEnum({ Noted: {} })

const Parent = Html.component({
	name: 'ArtifactViewerParent',
	props: Schema.Struct({ isDeleted: Schema.Boolean, taskId: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	update: { Noted: ($) => $.model },
	view: (h) =>
		ArtifactViewer(h, {
			props: {
				artifactId: 'artifact-1',
				artifact: {
					task_id: h.props.taskId,
					resource_owner_user_id: 'user-1',
					file_name: 'notes.txt',
					content: 'hello',
					storage_type: null,
					is_deleted: h.props.isDeleted,
				},
			},
		}),
})

const render = (props: { isDeleted: boolean; taskId: string | null }) =>
	Effect.runPromise(HtmlServer.renderToHtml(Parent, props).pipe(Effect.map(({ html }) => html)))

it('draws the deleted banner with its restore button only for a deleted artifact', async () => {
	const deleted = await render({ isDeleted: true, taskId: null })
	expect(deleted).toContain('This artifact was deleted')
	expect(deleted).toContain('Restore')
	expect(await render({ isDeleted: false, taskId: null })).not.toContain('This artifact was deleted')
})

it('draws the plain viewer in a padded container when the artifact has no task', async () => {
	const html = await render({ isDeleted: false, taskId: null })
	expect(html).toContain('class="p-4 w-full"')
	expect(html).toContain('hello')
})

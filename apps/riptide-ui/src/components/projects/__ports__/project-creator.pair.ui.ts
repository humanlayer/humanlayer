import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Schema } from 'effect'

import { ProjectLocationEditorForm } from '../ProjectLocationEditor.ui'

type Project = RiptideApiOutputs['projects']['v2']['list']['projects'][number]

// SAFETY: a story fixture holding the only field the form reads.
const project = {
	repositories: [{ repositoryIdentity: 'github.com/acme/web' }, { repositoryIdentity: 'github.com/acme/docs' }],
} as Pick<Project, 'repositories'>

const Message = UiSchema.TaggedEnum({ Ignored: {} })

// The port of the React story's form: the same project, remembered paths and picker.
export const ProjectLocationEditorFormPairDemo = Html.component({
	name: 'ProjectLocationEditorFormPairDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Message,
	restore: false,
}).make({
	init: () => ({}),
	update: (model) => model,
	view: (h) =>
		h.div.children(
			ProjectLocationEditorForm(h, {
				project,
				initialPaths: { 'github.com/acme/docs': '/Users/me/docs' },
				paths: {},
				pending: false,
				discoverRepositories: async () => [],
				onSelect: () => Message.Ignored(),
				onCancel: Message.Ignored(),
				onSave: Message.Ignored(),
			}),
		),
})

import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ProjectRepositoryEditor, ProjectRepositoryEditorProps } from '../ProjectRepositoryEditor.ui'

export const ProjectRepositoryEditorPairVariant = Schema.Literals([
	'single',
	'default-removable',
	'multiple-remotes',
	'roomy',
	'errors',
	'disabled',
])

export const repositoryValues = {
	path: '/Users/dev/code/humanlayer',
	remoteUrl: 'git@github.com:humanlayer/humanlayer.git',
	remotes: [{ name: 'origin', url: 'git@github.com:humanlayer/humanlayer.git' }],
	defaultBranch: 'main',
	default: false,
	copyGlobsText: '.env.local',
	setupCommand: 'bun install',
	autoPushBranch: true,
}

export const multipleRemotes = [
	{ name: 'origin', url: 'git@github.com:humanlayer/humanlayer.git' },
	{ name: 'upstream', url: 'git@github.com:acme/humanlayer.git' },
]

export const pairErrors = {
	remoteUrl: 'This repository is already in the project',
	defaultBranch: 'Default branch is required',
}

const RepositorySchema = ProjectRepositoryEditorProps.fields.repository

const PairMessage = UiSchema.TaggedEnum({
	ClickedMakeDefault: {},
	ChangedRemoteUrl: { url: Schema.String },
	ChangedDefaultBranch: { value: Schema.String },
	ChangedAutoPushBranch: { checked: Schema.Boolean },
	ChangedCopyGlobsText: { value: Schema.String },
	ChangedSetupCommand: { value: Schema.String },
})

const initialRepository = (variant: typeof ProjectRepositoryEditorPairVariant.Type) => {
	switch (variant) {
		case 'default-removable':
			return { ...repositoryValues, default: true }
		case 'multiple-remotes':
			return { ...repositoryValues, remotes: multipleRemotes }
		default:
			return repositoryValues
	}
}

// The caller's form state, as react-hook-form kept it in the React story.
export const ProjectRepositoryEditorPairDemo = Html.component({
	name: 'ProjectRepositoryEditorPairDemo',
	props: Schema.Struct({ variant: ProjectRepositoryEditorPairVariant }),
	model: Schema.Struct({ repository: RepositorySchema }),
	message: PairMessage,
}).make({
	init: ($) => ({ repository: initialRepository($.props.variant) }),
	update: {
		ClickedMakeDefault: ($) => $.evolve({ repository: (repository) => ({ ...repository, default: true }) }),
		ChangedRemoteUrl: ($, { url }) => $.evolve({ repository: (repository) => ({ ...repository, remoteUrl: url }) }),
		ChangedDefaultBranch: ($, { value }) =>
			$.evolve({ repository: (repository) => ({ ...repository, defaultBranch: value }) }),
		ChangedAutoPushBranch: ($, { checked }) =>
			$.evolve({ repository: (repository) => ({ ...repository, autoPushBranch: checked }) }),
		ChangedCopyGlobsText: ($, { value }) =>
			$.evolve({ repository: (repository) => ({ ...repository, copyGlobsText: value }) }),
		ChangedSetupCommand: ($, { value }) =>
			$.evolve({ repository: (repository) => ({ ...repository, setupCommand: value }) }),
	},
	view: (h, model) => {
		const variant = h.props.variant
		return ProjectRepositoryEditor(h, {
			props: {
				index: 0,
				repository: model.repository,
				errors: variant === 'errors' ? pairErrors : {},
				removable: variant === 'default-removable' || variant === 'disabled',
				disabled: variant === 'disabled',
				roomy: variant === 'roomy',
			},
			onEmit: {
				RequestedMakeDefault: () => PairMessage.ClickedMakeDefault(),
				RequestedRemove: () => undefined,
				ChangedRemoteUrl: ({ url }) => PairMessage.ChangedRemoteUrl({ url }),
				ChangedDefaultBranch: ({ value }) => PairMessage.ChangedDefaultBranch({ value }),
				ChangedAutoPushBranch: ({ checked }) => PairMessage.ChangedAutoPushBranch({ checked }),
				ChangedCopyGlobsText: ({ value }) => PairMessage.ChangedCopyGlobsText({ value }),
				ChangedSetupCommand: ({ value }) => PairMessage.ChangedSetupCommand({ value }),
				BlurredField: () => undefined,
			},
		})
	},
})

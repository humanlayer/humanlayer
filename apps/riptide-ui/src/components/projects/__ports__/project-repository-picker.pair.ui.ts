import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import {
	ProjectRepositoryPicker,
	ProjectRepositoryPickerContent,
	ProjectRepositoryPickerTrigger,
} from '../ProjectRepositoryPicker.ui'

export const ProjectRepositoryPickerPairVariant = Schema.Literals([
	'github',
	'staged',
	'empty',
	'not-connected',
	'loading',
	'error',
	'disabled',
])
type Variant = typeof ProjectRepositoryPickerPairVariant.Type

const repositories = [
	{
		connectionId: 'c1',
		repositoryId: '1',
		fullName: 'acme/web',
		accountLogin: 'acme',
		private: true,
		archived: false,
		defaultBranch: 'main',
	},
	{
		connectionId: 'c1',
		repositoryId: '2',
		fullName: 'acme/docs',
		accountLogin: 'acme',
		private: false,
		archived: false,
		defaultBranch: 'develop',
	},
	{
		connectionId: 'c2',
		repositoryId: '3',
		fullName: 'octo/old-service',
		accountLogin: 'octo',
		private: false,
		archived: true,
		defaultBranch: 'master',
	},
]

// What the React story passes too: the same data drives both sides of a pair.
export const pairPickerProps = (variant: Variant) => ({
	githubRepositories: variant === 'empty' || variant === 'not-connected' || variant === 'loading' ? [] : repositories,
	githubRepositoriesLoading: variant === 'loading',
	githubError: variant === 'error' ? 'Could not load GitHub repositories.' : undefined,
	githubConnected: variant === 'not-connected' ? false : undefined,
	discoverRepositories: async () => [],
	stagedIdentities: new Set(variant === 'staged' ? ['github.com/acme/web'] : []),
	disabled: variant === 'disabled',
})

// The text under the picker in the caller's `space-y-2` section, which a popup drawn beside the trigger must not disturb.
export const PAIR_PICKER_HINT = 'Choose a repository to configure its branch, files to copy, and setup command.'

export const ProjectRepositoryPickerPairDemo = Html.component({
	name: 'ProjectRepositoryPickerPairDemo',
	props: Schema.Struct({ variant: ProjectRepositoryPickerPairVariant }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: (_, message) => message,
	view: (h) =>
		ProjectRepositoryPicker(h, {
			props: pairPickerProps(h.props.variant),
			onEmit: { Selected: () => undefined },
			view: (picker) =>
				h.div
					.class('min-w-0 space-y-2')
					.children(
						ProjectRepositoryPickerContent(h, picker),
						ProjectRepositoryPickerTrigger(h, picker),
						h.p.class('text-xs text-muted-foreground').children(PAIR_PICKER_HINT),
					),
		}),
})

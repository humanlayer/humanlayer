import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'

import { openCloudUrl } from '@/lib/url-opener'
import { getOrgSettingsUrl } from '@/utils/artifact-links'

import { GitHubRepositoriesWithoutAppNote } from './GitHubRepositoriesWithoutAppNote.ui'

const WiredGitHubRepositoriesWithoutAppNoteMessage = UiSchema.TaggedEnum({ ClickedOpenSettings: {} })

const OpenOrgSettings = Command.make('app/github/OpenOrgSettingsFromNote', {}, () =>
	Effect.sync(() => openCloudUrl(getOrgSettingsUrl())).pipe(Effect.as(Component.noop)),
)

export const WiredGitHubRepositoriesWithoutAppNote = Html.component({
	name: 'WiredGitHubRepositoriesWithoutAppNote',
	props: Schema.Struct({ repositories: Schema.Array(Schema.String), isAdmin: Schema.Boolean }),
	model: Schema.Struct({}),
	message: WiredGitHubRepositoriesWithoutAppNoteMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedOpenSettings: ($) => $.run(OpenOrgSettings.make({})),
	},
	view: (h) =>
		GitHubRepositoriesWithoutAppNote(h, {
			repositories: h.props.repositories,
			isAdmin: h.props.isAdmin,
			onOpenSettings: WiredGitHubRepositoriesWithoutAppNoteMessage.ClickedOpenSettings(),
		}),
})

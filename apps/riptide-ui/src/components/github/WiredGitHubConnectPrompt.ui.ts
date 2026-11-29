import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'

import { connectIntegration } from '@/hooks/useConnectIntegrationAction.ui'
import { openCloudUrl } from '@/lib/url-opener'
import { getOrgSettingsUrl } from '@/utils/artifact-links'

import { GitHubConnectPrompt } from './GitHubConnectPrompt.ui'

const WiredGitHubConnectPromptMessage = UiSchema.TaggedEnum({
	ClickedOpenSettingsLink: {},
	ClickedAction: {},
})

const OpenOrgSettings = Command.make('app/github/OpenOrgSettingsFromPrompt', {}, () =>
	Effect.sync(() => openCloudUrl(getOrgSettingsUrl())).pipe(Effect.as(Component.noop)),
)

const ConnectGitHub = Command.make('app/github/ConnectGitHubFromPrompt', {}, () =>
	connectIntegration('github').pipe(Effect.as(Component.noop)),
)

export const WiredGitHubConnectPrompt = Html.component({
	name: 'WiredGitHubConnectPrompt',
	props: Schema.Struct({
		reason: Schema.Literals(['disabled', 'not_connected', 'repositories_without_app']),
		isAdmin: Schema.Boolean,
		repositories: Schema.optional(Schema.Array(Schema.String)),
	}),
	model: Schema.Struct({}),
	message: WiredGitHubConnectPromptMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedOpenSettingsLink: ($) => $.run(OpenOrgSettings.make({})),
		ClickedAction: ($) =>
			$.props.reason === 'repositories_without_app'
				? $.run(OpenOrgSettings.make({}))
				: $.run(ConnectGitHub.make({})),
	},
	view: (h) =>
		GitHubConnectPrompt(h, {
			reason: h.props.reason,
			isAdmin: h.props.isAdmin,
			settingsUrl: getOrgSettingsUrl(),
			repositories: h.props.repositories,
			onOpenExternal: WiredGitHubConnectPromptMessage.ClickedOpenSettingsLink(),
			onAction: WiredGitHubConnectPromptMessage.ClickedAction(),
		}),
})

import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { openCloudUrl } from '@/lib/url-opener'
import { getOrgSettingsUrl } from '@/utils/artifact-links'

import { GitHubPermissionPrompt } from './GitHubPermissionPrompt.ui'

const WiredGitHubPermissionPromptMessage = UiSchema.TaggedEnum({
	ChangedIsAdmin: { isAdmin: Schema.Boolean },
	ClickedOpenSettings: {},
})

const isAdminOf = (auth: { readonly roles?: ReadonlyArray<string> | null | undefined }) =>
	auth.roles?.includes('admin') ?? false

const OpenOrgSettings = Command.make('app/github/OpenOrgSettings', {}, () =>
	Effect.sync(() => openCloudUrl(getOrgSettingsUrl())).pipe(Effect.as(Component.noop)),
)

export const WiredGitHubPermissionPrompt = Html.component({
	name: 'WiredGitHubPermissionPrompt',
	props: Schema.Struct({}),
	model: Schema.Struct({ isAdmin: Schema.Boolean }),
	message: WiredGitHubPermissionPromptMessage,
}).make({
	init: () => ({ isAdmin: isAdminOf(readBridge(AuthBridge)) }),
	update: {
		ChangedIsAdmin: ($, { isAdmin }) => $.evolve({ isAdmin }),
		ClickedOpenSettings: ($) => $.run(OpenOrgSettings.make({})),
	},
	view: (h, model) =>
		GitHubPermissionPrompt(h, {
			isAdmin: model.isAdmin,
			settingsUrl: getOrgSettingsUrl(),
			onOpenExternal: WiredGitHubPermissionPromptMessage.ClickedOpenSettings(),
		}),
	subscriptions: () => [
		Subscription.make(
			'is-admin',
			browserAuthStream().pipe(
				Stream.map((auth) => WiredGitHubPermissionPromptMessage.ChangedIsAdmin({ isAdmin: isAdminOf(auth) })),
			),
		),
	],
})

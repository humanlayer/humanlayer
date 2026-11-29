import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'

import { AgentSettingsSection } from '@/components/settings/AgentSettingsSection.ui'
import { redirectIfSettingsSectionHidden } from '@/components/settings/settings-sections.ui'

// `useRedirectIfSettingsSectionHidden('agent')`, once when the route mounts.
const RedirectIfAgentHidden = Command.make('app/settings/RedirectIfAgentHidden', { args: {} }, () =>
	redirectIfSettingsSectionHidden('agent').pipe(Effect.as(Component.noop)),
)

// The agent settings page; opening it while the section is hidden sends you on to General (replacing the entry).
export const AgentSettingsRoute = Html.component({
	name: 'AgentSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: ($) => $.set({}).run(RedirectIfAgentHidden.make({})),
	update: {},
	view: (h) => AgentSettingsSection(h, { props: {} }),
})

import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { KeybindingsSettingsSection } from '@/components/settings/KeybindingsSettingsSection.ui'

export const KeybindingsSettingsRoute = Html.component({
	name: 'KeybindingsSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => KeybindingsSettingsSection(h, { props: {} }),
})

import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { UpdateProvider } from '@/hooks/use-update.ui'

import { UpdatesSettingsSection } from '../UpdatesSettingsSection.ui'

// The page under the port of the update provider, the way the ported settings tree will draw it.
export const UpdatesSettingsSectionDemo = Html.component({
	name: 'UpdatesSettingsSectionDemo',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => UpdateProvider(h, { props: {}, view: () => UpdatesSettingsSection(h, { props: {} }) }),
})

import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { TipsSettingsSection } from '@/components/settings/TipsSettingsSection.ui'

export const TipsSettingsRoute = Html.component({
	name: 'TipsSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => TipsSettingsSection(h, { props: {} }),
})

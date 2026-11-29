import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DaemonsSettingsSection } from '@/components/settings/DaemonsSettingsSection.ui'

export const DaemonsSettingsRoute = Html.component({
	name: 'DaemonsSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => DaemonsSettingsSection(h, { props: {} }),
})

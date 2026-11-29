import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ExperimentsSettingsSection } from '@/components/settings/ExperimentsSettingsSection.ui'

export const ExperimentsSettingsRoute = Html.component({
	name: 'ExperimentsSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => ExperimentsSettingsSection(h, { props: {} }),
})

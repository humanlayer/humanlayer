import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DiagnosticsSettingsSection } from '@/components/settings/DiagnosticsSettingsSection.ui'

export const DiagnosticsSettingsRoute = Html.component({
	name: 'DiagnosticsSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => DiagnosticsSettingsSection(h, { props: {} }),
})

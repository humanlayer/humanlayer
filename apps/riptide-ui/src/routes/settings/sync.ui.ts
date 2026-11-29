import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { SyncSettingsSection } from '@/components/settings/SyncSettingsSection.ui'

export const SyncSettingsRoute = Html.component({
	name: 'SyncSettingsRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => SyncSettingsSection(h, { props: {} }),
})

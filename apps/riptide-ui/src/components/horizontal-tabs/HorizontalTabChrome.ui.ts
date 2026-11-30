import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { HorizontalTabChromeKey, HorizontalTabChromeState } from './horizontalTabChromeKey'
import { HorizontalTabsProvider } from './HorizontalTabsProvider.ui'
import { HorizontalTabStrip } from './HorizontalTabStrip.ui'

// The port of `HorizontalTabChrome`, whose context stays for React callers. It shares `{ isStripVisible,
// ownsHorizontalChrome }` with everything drawn in its closure: draw it as
// `HorizontalTabChrome(h, { props: {}, view: () => children })` below a `HorizontalTabsProvider`. A reader lists
// `reads: { chrome: { owner: HorizontalTabChrome, optional: true } }` (`optional: true` is the context's default of
// `{ isStripVisible: false, ownsHorizontalChrome: false }`: with no owner, `h.reads.chrome` is `undefined`).
// `WiredNotificationBell` reads it by `HorizontalTabChromeKey` (`./horizontalTabChromeKey`), which this owner adopts.
export const HorizontalTabChrome = Html.component({
	name: 'HorizontalTabChrome',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	shares: {
		key: HorizontalTabChromeKey,
		value: ({ reads }) => {
			const tabs = reads.tabs
			const isStripVisible = tabs !== undefined && tabs.isAvailable && tabs.tabs.length > 1
			return { isStripVisible, ownsHorizontalChrome: isStripVisible }
		},
		schema: HorizontalTabChromeState,
	},
	reads: { tabs: { owner: HorizontalTabsProvider, optional: true } },
	restore: false,
}).make({
	init: () => ({}),
	update: ($) => $.model,
})

// The tab strip while the chrome shows it. Draw it as `HorizontalTabChromeStrip(h, { props: {} })` below `HorizontalTabChrome`.
export const HorizontalTabChromeStrip = Html.component({
	name: 'HorizontalTabChromeStrip',
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	reads: { chrome: { owner: HorizontalTabChromeKey, optional: true } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => (h.reads.chrome?.isStripVisible === true ? HorizontalTabStrip(h, { props: {} }) : h.text('')),
})

import { Component } from '@effect/ui'
import { Schema } from 'effect'

// The identity of `HorizontalTabChrome`'s shared value, apart from the owner so that `WiredNotificationBell`, which the
// tab strip draws, can read it without importing the owner (which imports the strip).
export const HorizontalTabChromeState = Schema.Struct({
	isStripVisible: Schema.Boolean,
	ownsHorizontalChrome: Schema.Boolean,
})

export const HorizontalTabChromeKey = Component.sharedKey({
	name: 'HorizontalTabChrome',
	schema: HorizontalTabChromeState,
})

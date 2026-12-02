import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import { RenderManyProp } from '@/effect-ui/render'

import { BetaBanner } from './components/BetaBanner.ui'
import { SonnerToastBridge } from './components/SonnerToastBridge.ui'
import { TabShortcuts } from './components/TabShortcuts.ui'
import { TabStrip } from './components/TabStrip.ui'
import { WiredUpdateNotices } from './components/UpdateNotices.ui'
import { HandWindowAppearance, isMinimalistDark, systemDarkStream } from './lib/color-scheme.ui'
import { storedWidthStyle } from './lib/panel-widths'
import type { ThemePreference } from './lib/ui-state.ui'
import { readStored, UiProvider, UiStateMessage } from './lib/ui-state.ui'

import './styles.css'

export const MinimalistFrameBodyMessage = UiSchema.TaggedEnum({
	ChangedSystemDark: { systemDark: Schema.Boolean },
	RequestedToastSonner: {
		text: Schema.String,
		action: Schema.optional(Schema.Struct({ label: Schema.String, run: opaque<() => void>() })),
	},
})

// The frame under its `UiProvider`: the root element with the theme class and the saved pane widths, the chrome, the
// content, the update notices and the Sonner bridge. `children` is the page.
export const MinimalistFrameBody = Html.component({
	name: 'MinimalistFrameBody',
	props: Schema.Struct({}),
	// The widths are read once: after that, resize handles set these variables on the element directly.
	model: Schema.Struct({ systemDark: Schema.Boolean, widths: Schema.Record(Schema.String, Schema.String) }),
	message: MinimalistFrameBodyMessage,
	slots: ['children'],
	reads: { ui: UiProvider },
	restore: false,
}).make({
	// The preference goes to the desktop window when the frame mounts; `PickedTheme` sends later changes.
	init: ($) =>
		$.set({ systemDark: false, widths: storedWidthStyle() }).run(
			HandWindowAppearance.make({ theme: readStored<ThemePreference>('hl-min-theme', 'system') }),
		),
	update: {
		ChangedSystemDark: ($, { systemDark }) => $.evolve({ systemDark }),
		RequestedToastSonner: ($, { text, action }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text, action })),
	},
	subscriptions: () => [
		Subscription.make(
			'system-dark',
			systemDarkStream().pipe(
				Stream.map((systemDark) => MinimalistFrameBodyMessage.ChangedSystemDark({ systemDark })),
			),
		),
	],
	view: (h, model) => {
		const dark = isMinimalistDark(h.reads.ui.theme, model.systemDark)
		return h.div
			.class(`minimalist-ui${dark ? ' dark' : ''}`)
			.style(model.widths)
			.attrs({ 'data-testid': 'minimalist-interface' })
			.children(
				h.div
					.class('minimalist-frame')
					.children(
						TabShortcuts(h, { props: {} }),
						TabStrip(h, { props: {} }),
						BetaBanner(h, { props: {} }),
						h.div.class('minimalist-content').children(h.slots.children),
					),
				...WiredUpdateNotices(h),
				SonnerToastBridge(h, {
					props: {},
					onEmit: {
						RequestedToast: ({ text, action }) =>
							MinimalistFrameBodyMessage.RequestedToastSonner({ text, action }),
					},
				}),
				// Where React hung the portal node; popups are drawn in place here, so nothing reads it.
				h.div,
			)
	},
})

/**
 * The minimalist interface's frame: its `UiProvider`, the themed root, the tab strip, the banner and the update notices.
 * Draw it as `MinimalistFrame(h, { slots: { children: page } })` under the root's `HorizontalTabsProvider` and
 * `UpdateProvider`. A page whose readers must find the `UiProvider` is passed as `props: { renderChildren }` instead: it
 * is drawn with this view's `h`, inside the provider's closure, where a slot's content (declared outside) is not.
 */
export const MinimalistFrame = Html.component({
	name: 'MinimalistFrame',
	props: Schema.Struct({ renderChildren: Schema.optional(RenderManyProp) }),
	model: Schema.Struct({}),
	message: Schema.Never,
	slots: ['children'],
	restore: false,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		UiProvider(h, {
			props: {},
			view: () =>
				MinimalistFrameBody(h, {
					slots: {
						children: h.props.renderChildren === undefined ? h.slots.children : h.props.renderChildren(h),
					},
				}),
		}),
})

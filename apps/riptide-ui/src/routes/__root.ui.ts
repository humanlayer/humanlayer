import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CodeLayerToaster } from '@humanlayer/ui/components/CodeLayerToaster'
import { MountReact } from '@humanlayer/ui/effect-ui/react-mount'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isMobileStream, readIsMobileNow } from '@humanlayer/ui/hooks/use-mobile.ui'
import { Effect, Schema, Stream } from 'effect'
import { createElement } from 'react'

import { CommandPalette } from '@/components/CommandPalette.ui'
import { FakeMacTrafficLights } from '@/components/dev/FakeMacTrafficLights.ui'
import { DynamicDocumentTitle } from '@/components/DynamicDocumentTitle.ui'
import { Footer } from '@/components/Footer.ui'
import { HorizontalTabChrome, HorizontalTabChromeStrip } from '@/components/horizontal-tabs/HorizontalTabChrome.ui'
import { HorizontalTabChromeKey } from '@/components/horizontal-tabs/horizontalTabChromeKey'
import { HotkeyHelpModal } from '@/components/HotkeyHelpModal.ui'
import { ProviderProvider } from '@/components/ProviderProvider.ui'
import { type Render, RenderProp } from '@/effect-ui/render'
import { pathnameStream, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { minimalistLayoutOf, minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { UpdateProvider, UpdateProviderMessage } from '@/hooks/use-update.ui'
import { isSharedArtifactRoute } from '@/lib/auth-routing'
import { hasTauriChrome, showsFakeWindowControls } from '@/lib/tauri-chrome'

// The minimalist frame is its own chunk: nothing else imports it.
const MinimalistFrame = Component.lazy('MinimalistFrame', () =>
	import('@/minimalist/MinimalistFrame.ui').then((module) => module.MinimalistFrame),
)

// Sonner's toaster stays on React: it is hosted on an element that sits where the toaster did.
export const renderToaster = () => createElement(CodeLayerToaster)

// `void initializeDefaultEditorFromEnv()`, once when the root mounts.
export const InitializeDefaultEditorFromEnv = Command.make('app/root/InitializeDefaultEditorFromEnv', {}, () =>
	Effect.tryPromise(() => useSettingsStore.getState().initializeDefaultEditorFromEnv()).pipe(
		Effect.ignore,
		Effect.as(Component.noop),
	),
)

// The shell routes draw their own titlebar, except on mobile.
const routeOwnsShellOf = (matches: ReadonlyArray<{ readonly routeId: string }>): boolean =>
	matches.some((match) => match.routeId === '/_app' || match.routeId === '/settings')

const RootAppFrameMessage = UiSchema.TaggedEnum({
	ChangedIsMobile: { isMobile: Schema.Boolean },
	ChangedRouteOwnsShell: { routeOwnsShell: Schema.Boolean },
	RequestedOpenUpdateModalFooter: {},
})

// The standard frame: the tab strip, the routed page, the palette, the hotkey help and the footer. It reads the tab
// chrome and the update state the providers above it own.
const RootAppFrame = Html.component({
	name: 'RootAppFrame',
	props: Schema.Struct({ roundedCornersEnabled: Schema.Boolean }),
	model: Schema.Struct({ isMobile: Schema.Boolean, routeOwnsShell: Schema.Boolean }),
	message: RootAppFrameMessage,
	slots: ['outlet'],
	reads: { chrome: { owner: HorizontalTabChromeKey, optional: true }, updates: UpdateProvider },
	restore: false,
}).make({
	init: () => ({
		isMobile: readIsMobileNow(),
		routeOwnsShell: routeOwnsShellOf(readRouter().state.matches),
	}),
	update: {
		ChangedIsMobile: ($, { isMobile }) => $.evolve({ isMobile }),
		ChangedRouteOwnsShell: ($, { routeOwnsShell }) => $.evolve({ routeOwnsShell }),
		RequestedOpenUpdateModalFooter: ($) =>
			$.send(UpdateProvider, UpdateProviderMessage.RequestedUpdateModalOpen({ open: true })),
	},
	subscriptions: () => [
		Subscription.make(
			'is-mobile',
			isMobileStream().pipe(Stream.map((isMobile) => RootAppFrameMessage.ChangedIsMobile({ isMobile }))),
		),
		Subscription.make(
			'route-owns-shell',
			routerStateStream((state) => routeOwnsShellOf(state.matches)).pipe(
				Stream.map((routeOwnsShell) => RootAppFrameMessage.ChangedRouteOwnsShell({ routeOwnsShell })),
			),
		),
	],
	view: (h, model) => {
		const { roundedCornersEnabled } = h.props
		const { updates } = h.reads
		const ownsHorizontalChrome = h.reads.chrome?.ownsHorizontalChrome === true
		const shellOwnsTitlebar = model.routeOwnsShell && !model.isMobile
		// React drew the title keeper beside this box: it draws nothing, so it sits first inside it.
		return h.div
			.class(
				`flex h-dvh max-h-dvh min-h-dvh flex-col overflow-hidden bg-background${roundedCornersEnabled ? ' rounded-corners' : ''}`,
			)
			.children(
				DynamicDocumentTitle(h, { props: {} }),
				HorizontalTabChromeStrip(h, { props: {} }),
				hasTauriChrome() && !shellOwnsTitlebar && !ownsHorizontalChrome
					? h.div.attr('data-tauri-drag-region', 'true').class('tauri-titlebar-drag-region')
					: null,
				h.div.class('flex min-h-0 flex-1 overflow-auto').children(h.slots.outlet),
				CommandPalette(h, { props: {} }),
				HotkeyHelpModal(h, { props: {} }),
				Footer(h, {
					props: { update: updates.update, isDownloading: updates.isDownloading },
					onEmit: { RequestedOpenUpdateModal: () => RootAppFrameMessage.RequestedOpenUpdateModalFooter() },
				}),
			)
	},
})

const RootLayoutMessage = UiSchema.TaggedEnum({
	ChangedPathname: { pathname: Schema.String },
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
	ChangedRoundedCorners: { roundedCornersEnabled: Schema.Boolean },
})

/**
 * The root layout: the toaster, the dev traffic lights and, inside every provider, the minimalist frame or the standard
 * frame around the routed page. Draw it as `RootLayout(h, { props: { outlet: (h) => page } })` where the router bridge
 * is published: the page is a `Render` prop, called inside the providers so that its readers find them. A component draws
 * one node, so the toaster, the traffic lights and the providers sit in one `contents` box. Radix's `TooltipProvider` has
 * no port: the tooltips need none.
 */
export const RootLayout = Html.component({
	name: 'RootLayout',
	props: Schema.Struct({ outlet: RenderProp }),
	model: Schema.Struct({
		pathname: Schema.String,
		minimalist: Schema.Boolean,
		roundedCornersEnabled: Schema.Boolean,
	}),
	message: RootLayoutMessage,
	restore: false,
}).make({
	init: ($) => {
		const { location } = readRouter().state
		const settings = useSettingsStore.getState()
		return $.set({
			pathname: location.pathname,
			minimalist: minimalistLayoutOf(settings.minimalistUiEnabled, location),
			roundedCornersEnabled: settings.roundedCornersEnabled,
		}).run(InitializeDefaultEditorFromEnv.make())
	},
	update: {
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
		ChangedMinimalistLayout: ($, { minimalist }) => $.evolve({ minimalist }),
		ChangedRoundedCorners: ($, { roundedCornersEnabled }) => $.evolve({ roundedCornersEnabled }),
	},
	subscriptions: () => [
		Subscription.make(
			'pathname',
			pathnameStream().pipe(Stream.map((pathname) => RootLayoutMessage.ChangedPathname({ pathname }))),
		),
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => RootLayoutMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
		Subscription.make(
			'rounded-corners',
			zustandStream(useSettingsStore, (state) => state.roundedCornersEnabled).pipe(
				Stream.map((roundedCornersEnabled) =>
					RootLayoutMessage.ChangedRoundedCorners({ roundedCornersEnabled }),
				),
			),
		),
	],
	view: (h, { pathname, minimalist, roundedCornersEnabled }) => {
		const sharedArtifactRoute = isSharedArtifactRoute(pathname)
		const showsStandardToaster = !minimalist || sharedArtifactRoute
		const { outlet } = h.props

		// The frame is drawn by the innermost provider, with its own `h`: everything in it is declared under the providers.
		const appFrame: Render = (inner) =>
			minimalist
				? MinimalistFrame(inner, {
						props: {
							renderChildren: (frame) => [DynamicDocumentTitle(frame, { props: {} }), outlet(frame)],
						},
						fallback: () => inner.text(''),
					})
				: HorizontalTabChrome(inner, {
						props: {},
						view: () =>
							RootAppFrame(inner, { props: { roundedCornersEnabled }, slots: { outlet: outlet(inner) } }),
					})

		return h.div.class('contents').children(
			showsStandardToaster
				? h.div
						.key('toaster')
						.style({ display: 'contents' })
						.onMount(MountReact({ render: renderToaster }))
				: null,
			showsFakeWindowControls() ? FakeMacTrafficLights(h) : null,
			ProviderProvider(h, { props: { children: sharedArtifactRoute ? outlet : appFrame } }),
		)
	},
})

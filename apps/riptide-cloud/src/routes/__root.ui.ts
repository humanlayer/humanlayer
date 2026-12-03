import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { CodeLayerToaster } from '@humanlayer/ui/components/CodeLayerToaster'
import { SidebarProvider, SidebarWrapper } from '@humanlayer/ui/components/sidebar.ui'
import type { Theme } from '@humanlayer/ui/components/theme-provider.ui'
import { ThemeProvider } from '@humanlayer/ui/components/theme-provider.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { MountReact } from '@humanlayer/ui/effect-ui/react-mount'
import { Schema, Stream } from 'effect'
import { createElement } from 'react'

import { AppSidebar } from '@/components/AppSidebar.ui'
import { BillingBannerRail } from '@/components/BillingBannerRail.ui'
import { DynamicDocumentTitle } from '@/components/DynamicDocumentTitle.ui'
import { FocusSourceHandler } from '@/components/FocusSourceHandler.ui'
import { Footer } from '@/components/Footer.ui'
import { Header } from '@/components/Header.ui'
import { FullScreenShell, LoadingShell } from '@/components/LoadingShell.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { HotkeyScopesProvider } from '@/effect-ui/hotkey-scopes.ui'
import { RenderProp } from '@/effect-ui/render'
import { pathnameStream, readRouter } from '@/effect-ui/router.ui'
import { isPublicRoute } from '@/lib/auth-routing'
import { AuthProvider } from '@/providers/AuthProvider.ui'
import { ElectricPreloadingProvider } from '@/providers/ElectricPreloadingProvider.ui'
import { SyncProvider } from '@/providers/SyncProvider.ui'

const THEME_STORAGE_KEY = 'codelayer-cloud-theme'
const DEFAULT_THEME: Theme = 'poimandres-vscode'

// Sonner's toaster stays on React: it is hosted on an element that sits where the toaster did.
const renderToaster = () => createElement(CodeLayerToaster)

const AppFrameMessage = UiSchema.TaggedEnum({
	ChangedAuth: { isLoading: Schema.Boolean, signedIn: Schema.Boolean },
	ChangedPathname: { pathname: Schema.String },
})

// The frame around the routed page: a loading shell until auth resolves, the full-screen shell for the public and
// organization routes (and while signed out), and otherwise the signed-in app with sync, the sidebar, the header, the
// billing banners and the footer. It reads auth from `AuthBridge`, which `AuthProvider` above it publishes.
const AppFrame = Html.component({
	name: 'AppFrame',
	props: Schema.Struct({ outlet: RenderProp }),
	model: Schema.Struct({ isLoading: Schema.Boolean, signedIn: Schema.Boolean, pathname: Schema.String }),
	message: AppFrameMessage,
	restore: false,
}).make({
	init: () => {
		const { isLoading, user } = readBridge(AuthBridge)
		return { isLoading, signedIn: !!user, pathname: readRouter().state.location.pathname }
	},
	update: {
		ChangedAuth: ($, { isLoading, signedIn }) => $.evolve({ isLoading, signedIn }),
		ChangedPathname: ($, { pathname }) => $.evolve({ pathname }),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => ({ isLoading: auth.isLoading, signedIn: !!auth.user })),
				Stream.changesWith(
					(left, right) => left.isLoading === right.isLoading && left.signedIn === right.signedIn,
				),
				Stream.map((auth) => AppFrameMessage.ChangedAuth(auth)),
			),
		),
		Subscription.make(
			'pathname',
			pathnameStream().pipe(Stream.map((pathname) => AppFrameMessage.ChangedPathname({ pathname }))),
		),
	],
	view: (h, { isLoading, signedIn, pathname }) => {
		const { outlet } = h.props
		const isOrganizationRoute = pathname.startsWith('/organizations/')
		const isFullScreenRoute = isPublicRoute(pathname) || isOrganizationRoute

		if (isLoading) {
			return LoadingShell(h)
		}

		if (!signedIn && !isFullScreenRoute) {
			return LoadingShell(h)
		}

		if (isFullScreenRoute) {
			return FullScreenShell(h, { children: [outlet(h)] })
		}

		// React drew a fragment of the title keeper, the toaster and the sidebar frame: a component draws one node, so they
		// sit in one `contents` box.
		return SyncProvider(h, {
			props: {},
			slots: {
				children: ElectricPreloadingProvider(h, {
					props: {},
					slots: {
						children: h.div.class('contents').children(
							DynamicDocumentTitle(h, {}),
							h.div
								.key('toaster')
								.style({ display: 'contents' })
								.onMount(MountReact({ render: renderToaster })),
							SidebarProvider(h, {
								props: {},
								view: (sidebar) =>
									SidebarWrapper(h).children(
										h.div
											.class(
												'flex flex-row w-full min-h-dvh h-dvh max-h-dvh bg-background text-foreground',
											)
											.children(
												AppSidebar(h, sidebar),
												h.div
													.class('flex flex-col grow max-w-full min-w-0 overflow-x-clip')
													.children(
														Header(h, sidebar),
														BillingBannerRail(h, { props: {} }),
														h.main.class('flex-1 overflow-auto').children(outlet(h)),
														Footer(h, {}),
													),
											),
									),
							}),
						),
					},
				}),
			},
		})
	},
})

/**
 * The root layout: the theme, the hotkey scopes, the focus source listener and auth around the app frame, which draws
 * the routed page. Each provider publishes its own value into the bridge before its children read it. Draw it as
 * `RootLayout(h, { props: { outlet: (h) => page } })` where the router bridge is published: the page is a `Render` prop,
 * called inside the providers. Radix's `TooltipProvider` has no port: the tooltips need none.
 */
export const RootLayout = Html.component({
	name: 'RootLayout',
	props: Schema.Struct({ outlet: RenderProp }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		ThemeProvider(h, {
			props: { defaultTheme: DEFAULT_THEME, storageKey: THEME_STORAGE_KEY },
			view: () =>
				HotkeyScopesProvider(h, {
					props: {},
					view: () =>
						h.div.class('contents').children(
							FocusSourceHandler(h, {}),
							AuthProvider(h, {
								props: {},
								slots: { children: AppFrame(h, { props: { outlet: h.props.outlet } }) },
							}),
						),
				}),
		}),
})

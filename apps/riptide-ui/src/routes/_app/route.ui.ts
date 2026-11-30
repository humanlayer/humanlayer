import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { ResizableCommand } from '@humanlayer/ui/components/resizable.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isMobileStream, readIsMobileNow } from '@humanlayer/ui/hooks/use-mobile.ui'
import { Effect, Schema, Stream } from 'effect'

import { AppShell } from '@/components/app/AppShell.ui'
import { BillingBannerRail } from '@/components/BillingBannerRail.ui'
import { KeyboardAreaArbiter } from '@/components/KeyboardAreaArbiter.ui'
import { MinimalistTryBanner } from '@/components/MinimalistTryBanner.ui'
import { NetworkOfflineBanner } from '@/components/NetworkOfflineBanner.ui'
import { ProjectSidebarV2 } from '@/components/project-sidebar/ProjectSidebarV2.ui'
import { WiredSidebarTaskTree } from '@/components/sidebar-task-tree/WiredSidebarTaskTree.ui'
import { SyncOfflineBanner } from '@/components/SyncOfflineBanner.ui'
import { ViewportFileDropOverlay } from '@/components/ViewportFileDropOverlay.ui'
import { readRouter, routerStateStream } from '@/effect-ui/router.ui'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useSidebarStore } from '@/hooks/stores/sidebarStore'
import { minimalistLayoutOf, minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { clearLegacyLocalStorage } from '@/lib/localStorage'
import { LEFT_SIDEBAR_PANEL_LAYOUT_KEY } from '@/lib/preferences'
import { AppShell as MinimalistAppShell } from '@/minimalist/components/AppShell.ui'

// The id the app shell gives its sidebar panel.
const SIDEBAR_PANEL_ID = 'app-shell-sidebar'

// Session/task detail render the breadcrumb inside their main column so the full-height right sidebar can span the
// window top-to-bottom.
const ownsBreadcrumb = (state: { readonly matches: ReadonlyArray<{ readonly routeId: string }> }): boolean =>
	state.matches.some((m) => m.routeId === '/_app/sessions/$sessionId' || m.routeId === '/_app/tasks/$taskId')

const ClearLegacyLocalStorage = Command.make('app/app-layout/ClearLegacyLocalStorage', {}, () =>
	Effect.sync(() => clearLegacyLocalStorage()).pipe(Effect.as(Component.noop)),
)

// Navigation drops the focus state the pointer set, before the next hover reads it.
const ClearFocus = Command.make('app/app-layout/ClearFocus', {}, () =>
	Effect.sync(() => useFocusStore.getState().clearFocus()).pipe(Effect.as(Component.noop)),
)

const SetSidebarCollapsed = Command.make(
	'app/app-layout/SetSidebarCollapsed',
	{ args: { collapsed: Schema.Boolean } },
	({ collapsed }) =>
		Effect.sync(() => useSidebarStore.getState().setSidebarCollapsed(collapsed)).pipe(Effect.as(Component.noop)),
)

const StandardAppLayoutMessage = UiSchema.TaggedEnum({
	StartedLayout: {},
	ChangedPathname: { pathname: Schema.String },
	ChangedPageOwnsBreadcrumb: { owns: Schema.Boolean },
	ChangedIsMobile: { isMobile: Schema.Boolean },
	ChangedSidebarCollapsed: { collapsed: Schema.Boolean },
	ChangedProjectsV2Enabled: { enabled: Schema.Boolean },
	ResizedSidebar: { asPercentage: Schema.Number },
	HandledSidebarCommand: { token: Schema.String },
})

const sidebarCommandOf = (collapsed: boolean, count: number) => ({
	token: `sidebar-command-${count}`,
	action: collapsed ? ('collapse' as const) : ('expand' as const),
	panel: SIDEBAR_PANEL_ID,
})

const ownsBreadcrumbNow = () => ownsBreadcrumb(readRouter().state)

// The standard layout: the banners above the app shell, whose sidebar is the project or task tree. Draw it with the
// routed page in the `outlet` slot.
const StandardAppLayout = Html.component({
	name: 'StandardAppLayout',
	props: Schema.Struct({}),
	model: Schema.Struct({
		pathname: Schema.String,
		pageOwnsBreadcrumb: Schema.Boolean,
		isMobile: Schema.Boolean,
		sidebarCollapsed: Schema.Boolean,
		projectsV2Enabled: Schema.Boolean,
		sidebarCommand: Schema.NullOr(ResizableCommand),
		sidebarCommandCount: Schema.Number,
		// The sidebar's first size report is the layout settling, not a drag.
		sidebarInteracted: Schema.Boolean,
	}),
	message: StandardAppLayoutMessage,
	slots: ['outlet'],
	restore: false,
}).make({
	init: () => {
		const collapsed = useSidebarStore.getState().sidebarCollapsed
		return {
			pathname: readRouter().state.location.pathname,
			pageOwnsBreadcrumb: ownsBreadcrumbNow(),
			isMobile: readIsMobileNow(),
			sidebarCollapsed: collapsed,
			projectsV2Enabled: useSettingsStore.getState().projectsV2Enabled,
			sidebarCommand: collapsed ? sidebarCommandOf(true, 1) : null,
			sidebarCommandCount: collapsed ? 1 : 0,
			sidebarInteracted: false,
		}
	},
	update: {
		StartedLayout: ($) => $.run(ClearLegacyLocalStorage.make({})),
		ChangedPathname: ($, { pathname }) =>
			pathname === $.model.pathname ? $.model : $.evolve({ pathname }).run(ClearFocus.make({})),
		ChangedPageOwnsBreadcrumb: ($, { owns }) => $.evolve({ pageOwnsBreadcrumb: owns }),
		ChangedIsMobile: ($, { isMobile }) => $.evolve({ isMobile }),
		ChangedProjectsV2Enabled: ($, { enabled }) => $.evolve({ projectsV2Enabled: enabled }),
		ChangedSidebarCollapsed: ($, { collapsed }) => {
			if (collapsed === $.model.sidebarCollapsed) {
				return $.model
			}
			const count = $.model.sidebarCommandCount + 1
			return $.evolve({
				sidebarCollapsed: collapsed,
				sidebarCommandCount: count,
				sidebarCommand: sidebarCommandOf(collapsed, count),
			})
		},
		ResizedSidebar: ($, { asPercentage }) => {
			if (!$.model.sidebarInteracted) {
				return asPercentage > 0 ? $.evolve({ sidebarInteracted: true }) : $.model
			}
			return $.run(SetSidebarCollapsed.make({ collapsed: asPercentage === 0 }))
		},
		HandledSidebarCommand: ($, { token }) =>
			$.model.sidebarCommand?.token === token ? $.evolve({ sidebarCommand: null }) : $.model,
	},
	subscriptions: () => [
		Subscription.make('start', Stream.make(StandardAppLayoutMessage.StartedLayout())),
		Subscription.make(
			'pathname',
			routerStateStream((state) => state.location.pathname).pipe(
				Stream.map((pathname) => StandardAppLayoutMessage.ChangedPathname({ pathname })),
			),
		),
		Subscription.make(
			'page-owns-breadcrumb',
			routerStateStream(ownsBreadcrumb).pipe(
				Stream.map((owns) => StandardAppLayoutMessage.ChangedPageOwnsBreadcrumb({ owns })),
			),
		),
		Subscription.make(
			'is-mobile',
			isMobileStream().pipe(Stream.map((isMobile) => StandardAppLayoutMessage.ChangedIsMobile({ isMobile }))),
		),
		Subscription.make(
			'sidebar-collapsed',
			zustandStream(useSidebarStore, (state) => state.sidebarCollapsed).pipe(
				Stream.map((collapsed) => StandardAppLayoutMessage.ChangedSidebarCollapsed({ collapsed })),
			),
		),
		Subscription.make(
			'projects-v2-enabled',
			zustandStream(useSettingsStore, (state) => state.projectsV2Enabled).pipe(
				Stream.map((enabled) => StandardAppLayoutMessage.ChangedProjectsV2Enabled({ enabled })),
			),
		),
	],
	view: (h, model) => {
		if (model.isMobile) {
			return h.div
				.class('flex min-h-0 flex-1 flex-col overflow-hidden')
				.children(
					KeyboardAreaArbiter(h, { props: {} }),
					ViewportFileDropOverlay(h, { props: {} }),
					NetworkOfflineBanner(h, { props: {} }),
					SyncOfflineBanner(h, { props: {} }),
					h.slots.outlet,
				)
		}
		return h.div.class('flex min-h-0 flex-1 flex-col overflow-hidden').children(
			KeyboardAreaArbiter(h, { props: {} }),
			ViewportFileDropOverlay(h, { props: {} }),
			NetworkOfflineBanner(h, { props: {} }),
			SyncOfflineBanner(h, { props: {} }),
			BillingBannerRail(h, { props: {} }),
			MinimalistTryBanner(h, { props: {} }),
			AppShell(h, {
				props: {
					layoutKey: LEFT_SIDEBAR_PANEL_LAYOUT_KEY,
					sidebarCommand: model.sidebarCommand ?? undefined,
					showBreadcrumb: !model.pageOwnsBreadcrumb,
				},
				onEmit: {
					ResizedSidebar: ({ asPercentage }) => StandardAppLayoutMessage.ResizedSidebar({ asPercentage }),
					HandledSidebarCommand: ({ token }) => StandardAppLayoutMessage.HandledSidebarCommand({ token }),
				},
				slots: {
					sidebar: model.projectsV2Enabled
						? ProjectSidebarV2(h, { props: {} })
						: WiredSidebarTaskTree(h, { props: {} }),
					children: h.slots.outlet,
				},
			}),
		)
	},
})

const AppLayoutMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
})

// The page of the `/_app` layout route: the minimalist frame or the standard one around the routed page. Draw it with
// the routed page in the `outlet` slot (React's `<Outlet />`), under a `UiProvider` and an `UpdateProvider`.
export const AppLayout = Html.component({
	name: 'AppLayout',
	props: Schema.Struct({}),
	model: Schema.Struct({ minimalist: Schema.Boolean }),
	message: AppLayoutMessage,
	slots: ['outlet'],
	restore: false,
}).make({
	init: () => ({
		minimalist: minimalistLayoutOf(useSettingsStore.getState().minimalistUiEnabled, readRouter().state.location),
	}),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) => $.evolve({ minimalist }),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => AppLayoutMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
	],
	view: (h, model) =>
		model.minimalist
			? MinimalistAppShell(h, { props: {}, slots: { children: h.slots.outlet } })
			: StandardAppLayout(h, { props: {}, slots: { outlet: h.slots.outlet } }),
})

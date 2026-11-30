import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	ResizableCommand,
	ResizableGroupRoot,
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from '@humanlayer/ui/components/resizable.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { AppBreadcrumb } from '@/components/AppBreadcrumb.ui'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useTaskDiffReviewStore } from '@/hooks/stores/taskDiffReviewStore'

const SIDEBAR_PANEL_ID = 'app-shell-sidebar'

const Layout = Schema.Record(Schema.String, Schema.Number)

// The key `useDefaultLayout({ id })` stores under, in the library's format: the layout record itself.
const storageKeyOf = (layoutKey: string | undefined): string => `react-resizable-panels:${layoutKey ?? 'app-shell'}`

const isLayout = (value: unknown): value is typeof Layout.Type =>
	typeof value === 'object' &&
	value !== null &&
	!Array.isArray(value) &&
	Object.values(value).every((size) => typeof size === 'number')

// `useDefaultLayout`'s read of the saved layout; null when none was stored or it is not one.
const readStoredLayout = (layoutKey: string | undefined): typeof Layout.Type | null => {
	try {
		const raw = window.localStorage.getItem(storageKeyOf(layoutKey))
		if (raw === null) {
			return null
		}
		const parsed: unknown = JSON.parse(raw)
		return isLayout(parsed) ? parsed : null
	} catch {
		return null
	}
}

const SaveLayout = Command.make(
	'app/app-shell/SaveLayout',
	{ args: { layoutKey: Schema.optional(Schema.String), layout: Layout } },
	({ layoutKey, layout }) =>
		Effect.try(() => window.localStorage.setItem(storageKeyOf(layoutKey), JSON.stringify(layout))).pipe(
			Effect.ignore,
			Effect.as(Component.noop),
		),
)

export const AppShellProps = Schema.Struct({
	// Default `true`: the sidebar is a resizable, collapsible panel whose split is saved under `layoutKey`. `false`: a
	// static column sized to its own content, with no handle and no collapse.
	resizableSidebar: Schema.optional(Schema.Boolean),
	// The storage key of the sidebar/main split. Resizable mode only.
	layoutKey: Schema.optional(Schema.String),
	// `sidebarPanelRef`'s `collapse()` and `expand()`: send each request with a new `token` and clear the prop when
	// `HandledSidebarCommand` reports it. Resizable mode only.
	sidebarCommand: Schema.optional(ResizableCommand),
	// Default `true`: the shared `AppBreadcrumb` row above the main content.
	showBreadcrumb: Schema.optional(Schema.Boolean),
})

export const AppShellEvents = UiSchema.TaggedEnum({
	// `onSidebarResize`: the sidebar panel's size changed (also when it first measures).
	ResizedSidebar: { asPercentage: Schema.Number, inPixels: Schema.Number },
	HandledSidebarCommand: { token: Schema.String },
})

const AppShellMessage = UiSchema.TaggedEnum({
	ChangedDiffFullscreenOpen: { open: Schema.Boolean },
	SettledLayout: { layout: Layout },
	ResizedSidebarPanel: { asPercentage: Schema.Number, inPixels: Schema.Number },
	HandledSidebarPanelCommand: { token: Schema.String },
})

/**
 * The reusable app frame: a left sidebar and a main panel that renders the shared `AppBreadcrumb` above the route
 * children. Draw it as `AppShell(h, { props: { layoutKey?, resizableSidebar?, showBreadcrumb?, sidebarCommand? }, onEmit:
 * { ResizedSidebar: ({ asPercentage, inPixels }) => msg, HandledSidebarCommand: ({ token }) => msg }, slots: { sidebar, children } })`.
 */
export const AppShell = Html.component({
	name: 'AppShell',
	props: AppShellProps,
	model: Schema.Struct({ defaultLayout: Schema.NullOr(Layout), diffFullscreenOpen: Schema.Boolean }),
	message: AppShellMessage,
	events: AppShellEvents,
	slots: ['sidebar', 'children'],
	restore: false,
}).make({
	init: ({ props }) => ({
		defaultLayout: props.resizableSidebar === false ? null : readStoredLayout(props.layoutKey),
		diffFullscreenOpen: useTaskDiffReviewStore.getState().fullscreenDialogOpen,
	}),
	update: {
		ChangedDiffFullscreenOpen: ($, { open }) => $.evolve({ diffFullscreenOpen: open }),
		SettledLayout: ($, { layout }) => $.run(SaveLayout.make({ layoutKey: $.props.layoutKey, layout })),
		ResizedSidebarPanel: ($, { asPercentage, inPixels }) =>
			$.emit(AppShellEvents.ResizedSidebar({ asPercentage, inPixels })),
		HandledSidebarPanelCommand: ($, { token }) => $.emit(AppShellEvents.HandledSidebarCommand({ token })),
	},
	subscriptions: ({ props }) => [
		props.resizableSidebar !== false &&
			Subscription.make(
				'diff-fullscreen-open',
				zustandStream(useTaskDiffReviewStore, (state) => state.fullscreenDialogOpen).pipe(
					Stream.map((open) => AppShellMessage.ChangedDiffFullscreenOpen({ open })),
				),
			),
	],
	view: (h, model) => {
		const { resizableSidebar = true, showBreadcrumb = true, sidebarCommand } = h.props
		// Breadcrumb + route children, shared by both shell variants.
		const mainPanel = () =>
			h.div
				.class('flex h-full min-h-0 flex-col overflow-hidden')
				.attr('data-focus-area', FOCUSED_AREAS.MAIN)
				.children(
					showBreadcrumb ? AppBreadcrumb(h, { props: {} }) : null,
					h.div.class('min-h-0 flex-1 overflow-hidden').children(h.slots.children),
				)

		if (!resizableSidebar) {
			return h.div
				.class('flex min-h-0 flex-1 overflow-hidden')
				.children(
					h.div
						.class('h-full shrink-0')
						.attr('data-focus-area', FOCUSED_AREAS.LEFT_NAV)
						.children(h.slots.sidebar),
					h.div.class('min-w-0 flex-1 overflow-hidden').children(mainPanel()),
				)
		}

		return ResizablePanelGroup(h, {
			props: {
				orientation: 'horizontal',
				disabled: model.diffFullscreenOpen,
				defaultLayout: model.defaultLayout ?? undefined,
				panels: [
					{
						id: SIDEBAR_PANEL_ID,
						defaultSize: '25%',
						minSize: '320px',
						collapsible: true,
						collapsedSize: 0,
						reportsResize: true,
					},
					{ id: 'main' },
				],
				command: sidebarCommand,
			},
			onEmit: {
				ChangedLayout: () => undefined,
				SettledLayout: ({ layout }) => AppShellMessage.SettledLayout({ layout }),
				ResizedPanel: ({ panel, asPercentage, inPixels }) =>
					panel === SIDEBAR_PANEL_ID
						? AppShellMessage.ResizedSidebarPanel({ asPercentage, inPixels })
						: undefined,
				HandledCommand: ({ token }) => AppShellMessage.HandledSidebarPanelCommand({ token }),
			},
			view: (group) =>
				ResizableGroupRoot(h, group, { class: 'h-auto min-h-0 flex-1 overflow-hidden' }).children(
					ResizablePanel(h, group, { id: SIDEBAR_PANEL_ID }).children(
						h.div.class('h-full').attr('data-focus-area', FOCUSED_AREAS.LEFT_NAV).children(h.slots.sidebar),
					),
					ResizableHandle(h, group, { after: SIDEBAR_PANEL_ID, withHandle: true }),
					ResizablePanel(h, group, { id: 'main' }).children(mainPanel()),
				),
		})
	},
})

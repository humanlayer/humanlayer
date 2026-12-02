import type { Html } from '@effect/ui/html'
import { SidebarTrigger, type SidebarParts } from '@humanlayer/ui/components/sidebar.ui'

import { AppBreadcrumb } from './AppBreadcrumb.ui'

// The header bar: `Header(h, sidebar)` inside the `SidebarProvider` closure, with `sidebar` its `SidebarParts`.
export const Header = <Msg>(h: Html.H<Msg>, sidebar: SidebarParts) =>
	h.header
		.class('flex items-center gap-2 px-3 py-1.5 border-b border-border bg-secondary/30 w-full shrink-0')
		.children(SidebarTrigger(h, sidebar), AppBreadcrumb(h, { key: 'app-breadcrumb' }))

import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Inbox, Search, Settings } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuButtonWithTooltip,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  SidebarWrapper,
} from '../sidebar.ui'

export const SidebarPairDemo = Html.component({
  name: 'SidebarPairDemo',
  props: Schema.Struct({
    defaultOpen: Schema.optional(Schema.Boolean),
    side: Schema.optional(Schema.Literals(['left', 'right'])),
    variant: Schema.optional(Schema.Literals(['sidebar', 'floating', 'inset'])),
    collapsible: Schema.optional(Schema.Literals(['offcanvas', 'icon', 'none'])),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    SidebarProvider(h, {
      props: { defaultOpen: h.props.defaultOpen },
      onEmit: { Toggled: () => undefined },
      view: (sidebar) =>
        SidebarWrapper(h).children(
          Sidebar(h, sidebar, {
            side: h.props.side,
            variant: h.props.variant,
            collapsible: h.props.collapsible,
            children: [
              SidebarHeader(h).children('Header'),
              SidebarContent(h).children(
                SidebarGroup(h).children(
                  SidebarGroupLabel(h).children('Application'),
                  SidebarGroupContent(h).children(
                    SidebarMenu(h).children(
                      SidebarMenuItem(h).key('search').children(
                        SidebarMenuButtonWithTooltip(h, sidebar, {
                          key: 'search',
                          isActive: true,
                          tooltip: 'Search',
                          children: [Icon(h, 'Search', Search), h.span.children('Search')],
                        }),
                      ),
                      SidebarMenuItem(h).key('inbox').children(
                        SidebarMenuButtonWithTooltip(h, sidebar, {
                          key: 'inbox',
                          tooltip: 'Inbox',
                          children: [Icon(h, 'Inbox', Inbox), h.span.children('Inbox')],
                        }),
                        SidebarMenuBadge(h).children('12'),
                      ),
                      SidebarMenuItem(h).key('settings').children(
                        SidebarMenuButton(h, { variant: 'outline', size: 'sm' }).children(
                          Icon(h, 'Settings', Settings),
                          h.span.children('Settings'),
                        ),
                        SidebarMenuAction(h, { showOnHover: true }).children('+'),
                        SidebarMenuSub(h).children(
                          SidebarMenuSubItem(h).children(SidebarMenuSubButton(h, { isActive: true }).children('Profile')),
                          SidebarMenuSubItem(h).children(SidebarMenuSubButton(h, { size: 'sm' }).children('Billing')),
                        ),
                      ),
                    ),
                  ),
                ),
                SidebarSeparator(h),
              ),
              SidebarFooter(h).children('Footer'),
              SidebarRail(h, sidebar),
            ],
          }),
          SidebarInset(h).children(
            h.header.class('flex h-12 items-center gap-2 border-b px-2').children(SidebarTrigger(h, sidebar), 'Content'),
            h.div.class('p-4').children(SidebarMenuSkeleton(h, { key: 'skeleton', props: { showIcon: true } })),
          ),
        ),
    }),
})

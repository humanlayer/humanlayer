import type { Html } from '@effect/ui/html'

export const SidebarScrollArea = <Msg>(h: Html.H<Msg>) => h.div.class('flex-1 overflow-y-auto')

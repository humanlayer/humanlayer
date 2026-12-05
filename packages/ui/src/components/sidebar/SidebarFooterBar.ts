import type { Html } from '@effect/ui/html'

export const SidebarFooterBar = <Msg>(h: Html.H<Msg>) =>
  h.div.class('flex shrink-0 items-center gap-2 px-3 py-1 text-[10px] text-muted-foreground')

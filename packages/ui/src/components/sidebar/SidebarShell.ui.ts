import type { Html } from '@effect/ui/html'

import { cn } from '../../lib/utils'

/** Pure column shell. Production and stories own every stacked child. */
export const SidebarShell = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div.class(cn('flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground', input?.class))

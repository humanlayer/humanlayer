import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'

// The React version rendered nothing while `isLoading` was false: the caller draws this only while loading, and chains `.children(...)`.
export const LoadingStatusBar = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'loading-status-bar' })
    .class(
      cn(
        'absolute bottom-0 left-0 w-full',
        'px-3 py-1.5',
        'bg-accent/10',
        'font-mono text-xs uppercase tracking-wider text-muted-foreground',
        'transition-[opacity,transform] duration-300 ease-out',
        'translate-y-0 opacity-100',
        input?.class,
      ),
    )

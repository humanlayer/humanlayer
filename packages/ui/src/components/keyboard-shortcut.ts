import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'

export type KeyboardShortcutSize = 'sm' | 'md' | 'xs'

const SIZE_CLASSES = { sm: 'text-sm', md: 'text-md', xs: 'text-xs' } as const

// Draw the label with the caller's chain: `KeyboardShortcut(h, { size: 'xs' }).children('⌘+K')`.
export const KeyboardShortcut = <Msg>(
  h: Html.H<Msg>,
  input?: { readonly size?: KeyboardShortcutSize | undefined; readonly class?: string | undefined },
) =>
  h.kbd
    .attrs({ 'data-slot': 'keyboard-shortcut' })
    .class(
      cn(
        'pointer-events-none inline-flex md:h-5 sm:h-4 xs:h-3 select-none items-center gap-1',
        'rounded border bg-muted px-1.5 font-mono text-sm font-medium',
        'text-muted-foreground',
        SIZE_CLASSES[input?.size ?? 'sm'],
        input?.class,
      ),
    )

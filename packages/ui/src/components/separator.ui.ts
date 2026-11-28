import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'

export const Separator = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly orientation?: 'horizontal' | 'vertical' | undefined
    readonly decorative?: boolean | undefined
    readonly class?: string | undefined
  } = {},
) => {
  const orientation = input.orientation ?? 'horizontal'
  const decorative = input.decorative ?? true
  return h.div
    .attrs({
      'data-orientation': orientation,
      role: decorative ? 'none' : 'separator',
      'aria-orientation': decorative || orientation !== 'vertical' ? undefined : 'vertical',
      'data-slot': 'separator',
    })
    .class(
      cn(
        'bg-border shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px',
        input.class,
      ),
    )
}

import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'

export const Label = <Msg>(h: Html.H<Msg>, input: { readonly class?: string | undefined } = {}) =>
  h.label
    .attrs({ 'data-slot': 'label' })
    .class(
      cn(
        'flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
        input.class,
      ),
    )

import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'

export const Skeleton = <Msg>(h: Html.H<Msg>, input: { readonly class?: string | undefined } = {}) =>
  h.div.attrs({ 'data-slot': 'skeleton' }).class(cn('bg-accent animate-pulse rounded-md', input.class))

import type { Html } from '@effect/ui/html'
import type { VariantProps } from 'class-variance-authority'

import { cn } from '../lib/utils'
import { alertVariants } from './alert'

export const Alert = <Msg>(
  h: Html.H<Msg>,
  input?: VariantProps<typeof alertVariants> & { readonly class?: string | undefined },
) =>
  h.div
    .attrs({ 'data-slot': 'alert', role: 'alert' })
    .class(cn(alertVariants({ variant: input?.variant }), input?.class))

export const AlertTitle = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'alert-title' })
    .class(cn('col-start-2 line-clamp-1 min-h-4 font-medium tracking-tight', input?.class))

export const AlertDescription = <Msg>(h: Html.H<Msg>, input?: { readonly class?: string | undefined }) =>
  h.div
    .attrs({ 'data-slot': 'alert-description' })
    .class(
      cn('text-muted-foreground col-start-2 grid justify-items-start gap-1 text-sm [&_p]:leading-relaxed', input?.class),
    )

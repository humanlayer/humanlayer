import type { Html } from '@effect/ui/html'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '../lib/utils'

export const alertVariants = cva(
  'relative w-full rounded-lg border px-4 py-3 text-sm grid has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr] grid-cols-[0_1fr] has-[>svg]:gap-x-3 gap-y-0.5 items-start [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current',
  {
    variants: {
      variant: {
        default: 'bg-card text-card-foreground',
        destructive:
          'text-destructive bg-card [&>svg]:text-current *:data-[slot=alert-description]:text-destructive/90',
        warning:
          'text-amber-600 dark:text-amber-500 bg-card border-amber-500/50 [&>svg]:text-current *:data-[slot=alert-description]:text-amber-600/90 dark:*:data-[slot=alert-description]:text-amber-500/90',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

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

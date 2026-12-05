import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'

interface CardInput {
  readonly class?: string | undefined
}

export const Card = <Msg>(h: Html.H<Msg>, input?: CardInput) =>
  h.div
    .attrs({ 'data-slot': 'card' })
    .class(cn('bg-card text-card-foreground flex flex-col gap-6 rounded-none border border-border pb-2 font-mono', input?.class))

export const CardHeader = <Msg>(h: Html.H<Msg>, input?: CardInput) =>
  h.div
    .attrs({ 'data-slot': 'card-header' })
    .class(
      cn(
        '@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6',
        input?.class,
      ),
    )

export const CardTitle = <Msg>(h: Html.H<Msg>, input?: CardInput) =>
  h.div
    .attrs({ 'data-slot': 'card-title' })
    .class(cn('leading-none font-semibold font-mono text-accent uppercase tracking-wider', input?.class))

export const CardDescription = <Msg>(h: Html.H<Msg>, input?: CardInput) =>
  h.div.attrs({ 'data-slot': 'card-description' }).class(cn('text-muted-foreground text-sm font-mono', input?.class))

export const CardAction = <Msg>(h: Html.H<Msg>, input?: CardInput) =>
  h.div
    .attrs({ 'data-slot': 'card-action' })
    .class(cn('col-start-2 row-span-2 row-start-1 self-start justify-self-end', input?.class))

export const CardContent = <Msg>(h: Html.H<Msg>, input?: CardInput) =>
  h.div.attrs({ 'data-slot': 'card-content' }).class(cn('px-6', input?.class))

export const CardFooter = <Msg>(h: Html.H<Msg>, input?: CardInput) =>
  h.div
    .attrs({ 'data-slot': 'card-footer' })
    .class(cn('flex items-center px-6 [.border-t]:pt-6', input?.class))

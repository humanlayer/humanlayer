import type { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { ChevronRight, Ellipsis } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

interface BreadcrumbInput {
  readonly class?: string | undefined
}

export type BreadcrumbLinkElement<Msg, R = never> = Html.Element<Msg, R, Html.EventsOf<'a'>, HTMLAnchorElement, 'a'>

export const Breadcrumb = <Msg>(h: Html.H<Msg>) => h.nav.attrs({ 'aria-label': 'breadcrumb', 'data-slot': 'breadcrumb' })

export const BreadcrumbList = <Msg>(h: Html.H<Msg>, input?: BreadcrumbInput) =>
  h.ol
    .attrs({ 'data-slot': 'breadcrumb-list' })
    .class(
      cn('text-muted-foreground flex flex-wrap items-center gap-1.5 text-sm break-words sm:gap-2.5', input?.class),
    )

export const BreadcrumbItem = <Msg>(h: Html.H<Msg>, input?: BreadcrumbInput) =>
  h.li.attrs({ 'data-slot': 'breadcrumb-item' }).class(cn('inline-flex items-center gap-1.5', input?.class))

// `element` is the Radix `asChild` child (a router link, say); it defaults to a plain `<a>`.
export const BreadcrumbLink = <Msg, R = never>(
  h: Html.H<Msg>,
  input?: BreadcrumbInput & { readonly element?: BreadcrumbLinkElement<Msg, R> | undefined },
) =>
  (input?.element ?? h.a)
    .attrs({ 'data-slot': 'breadcrumb-link', tabindex: '-1' })
    .class(cn('hover:text-foreground transition-colors', input?.class))

export const BreadcrumbPage = <Msg>(h: Html.H<Msg>, input?: BreadcrumbInput) =>
  h.span
    .attrs({ 'data-slot': 'breadcrumb-page', role: 'link', 'aria-disabled': 'true', 'aria-current': 'page' })
    .class(cn('text-foreground font-normal', input?.class))

// `children` replaces the default chevron, as the React `children ?? <ChevronRight />` did.
export const BreadcrumbSeparator = <Msg, C extends View.Children<Msg> = []>(
  h: Html.H<Msg>,
  input?: BreadcrumbInput & { readonly children?: C | undefined },
) =>
  h.li
    .attrs({ 'data-slot': 'breadcrumb-separator', role: 'presentation', 'aria-hidden': 'true' })
    .class(cn('[&>svg]:size-3.5', input?.class))
    .children(input?.children ?? Icon(h, 'ChevronRight', ChevronRight))

export const BreadcrumbEllipsis = <Msg>(h: Html.H<Msg>, input?: BreadcrumbInput) =>
  h.span
    .attrs({ 'data-slot': 'breadcrumb-ellipsis', role: 'presentation', 'aria-hidden': 'true' })
    .class(cn('flex size-9 items-center justify-center', input?.class))
    .children(Icon(h, 'Ellipsis', Ellipsis, { class: 'size-4' }), h.span.class('sr-only').children('More'))

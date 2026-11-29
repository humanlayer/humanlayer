import type { Html } from '@effect/ui/html'
import type { VariantProps } from 'class-variance-authority'

import { cn } from '../lib/utils'
import { itemMediaVariants, itemVariants } from './item'
import { Separator } from './separator.ui'

interface ItemInput {
  readonly class?: string | undefined
}

interface Styleable<Self> {
  attrs(attributes: { readonly [name: string]: string | undefined }): Self
  class(...tokens: ReadonlyArray<string>): Self
}

export const ItemGroup = <Msg>(h: Html.H<Msg>, input?: ItemInput) =>
  h.div.attrs({ role: 'list', 'data-slot': 'item-group' }).class(cn('group/item-group flex flex-col', input?.class))

export const ItemSeparator = <Msg>(
  h: Html.H<Msg>,
  input?: ItemInput & { readonly decorative?: boolean | undefined },
) =>
  Separator(h, { orientation: 'horizontal', decorative: input?.decorative, class: cn('my-0', input?.class) }).attrs({
    'data-slot': 'item-separator',
  })

type ItemElement<Msg> = Html.Element<Msg, never, Html.EventsOf<'div'>, HTMLDivElement, 'div'>

type ItemOptions = ItemInput & VariantProps<typeof itemVariants>

const decorate = <B extends Styleable<B>>(builder: B, input: ItemOptions) => {
  const variant = input.variant ?? 'default'
  const size = input.size ?? 'default'
  return builder
    .attrs({ 'data-slot': 'item', 'data-variant': variant, 'data-size': size })
    .class(cn(itemVariants({ variant, size, className: input.class })))
}

// `element` is the Slot child of `asChild` (a link, say): any element builder; it is returned decorated.
export function Item<Msg>(h: { readonly div: ItemElement<Msg> }, input?: ItemOptions): ItemElement<Msg>
export function Item<Msg, El extends Styleable<El>>(
  h: { readonly div: ItemElement<Msg> },
  input: ItemOptions & { readonly element: El },
): El
export function Item<Msg, El extends Styleable<El>>(
  h: { readonly div: ItemElement<Msg> },
  input: ItemOptions & { readonly element?: El | undefined } = {},
) {
  return input.element === undefined ? decorate(h.div, input) : decorate(input.element, input)
}

export const ItemMedia = <Msg>(h: Html.H<Msg>, input?: ItemInput & VariantProps<typeof itemMediaVariants>) => {
  const variant = input?.variant ?? 'default'
  return h.div
    .attrs({ 'data-slot': 'item-media', 'data-variant': variant })
    .class(cn(itemMediaVariants({ variant, className: input?.class })))
}

export const ItemContent = <Msg>(h: Html.H<Msg>, input?: ItemInput) =>
  h.div
    .attrs({ 'data-slot': 'item-content' })
    .class(cn('flex flex-1 flex-col gap-1 [&+[data-slot=item-content]]:flex-none', input?.class))

export const ItemTitle = <Msg>(h: Html.H<Msg>, input?: ItemInput) =>
  h.div
    .attrs({ 'data-slot': 'item-title' })
    .class(cn('flex w-fit items-center gap-2 text-sm leading-snug font-medium uppercase tracking-wider', input?.class))

export const ItemDescription = <Msg>(h: Html.H<Msg>, input?: ItemInput) =>
  h.p
    .attrs({ 'data-slot': 'item-description' })
    .class(
      cn(
        'text-muted-foreground line-clamp-2 text-sm leading-normal font-normal text-balance normal-case tracking-normal',
        '[&>a:hover]:text-primary [&>a]:underline [&>a]:underline-offset-4',
        input?.class,
      ),
    )

export const ItemActions = <Msg>(h: Html.H<Msg>, input?: ItemInput) =>
  h.div.attrs({ 'data-slot': 'item-actions' }).class(cn('flex items-center gap-2', input?.class))

export const ItemHeader = <Msg>(h: Html.H<Msg>, input?: ItemInput) =>
  h.div.attrs({ 'data-slot': 'item-header' }).class(cn('flex basis-full items-center justify-between gap-2', input?.class))

export const ItemFooter = <Msg>(h: Html.H<Msg>, input?: ItemInput) =>
  h.div.attrs({ 'data-slot': 'item-footer' }).class(cn('flex basis-full items-center justify-between gap-2', input?.class))

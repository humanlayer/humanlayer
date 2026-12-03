import type { Html } from '@effect/ui/html'
import type { VariantProps } from 'class-variance-authority'

import { cn } from '../lib/utils'
import { badgeVariants } from './badge.react'

type SpanElement<Msg, R> = Html.Element<Msg, R, Html.EventsOf<'span'>, HTMLSpanElement, 'span'>

type BadgeInput = VariantProps<typeof badgeVariants> & { readonly class?: string | undefined }

interface Styleable<Self> {
  attrs(attributes: { readonly [name: string]: string | undefined }): Self
  class(...tokens: ReadonlyArray<string | false | null | undefined>): Self
}

// `element` is the Slot child of `asChild` (a button, a link): any element builder; it is returned decorated.
export function Badge<Msg, R = never>(
  h: { readonly span: SpanElement<Msg, never> },
  input?: BadgeInput & { readonly element?: SpanElement<Msg, R> | undefined },
): SpanElement<Msg, R>
export function Badge<Msg, El extends Styleable<El>>(
  h: { readonly span: SpanElement<Msg, never> },
  input: BadgeInput & { readonly element: El },
): El
export function Badge<Msg, El extends Styleable<El>>(
  h: { readonly span: SpanElement<Msg, never> },
  input: BadgeInput & { readonly element?: El | undefined } = {},
) {
  const element: Styleable<El> | SpanElement<Msg, never> = input.element ?? h.span
  return element.attrs({ 'data-slot': 'badge' }).class(cn(badgeVariants({ variant: input.variant }), input.class))
}

import type { Html } from '@effect/ui/html'
import type { VariantProps } from 'class-variance-authority'

import { cn } from '../lib/utils'
import { badgeVariants } from './badge'

type SpanElement<Msg, R> = Html.Element<Msg, R, Html.EventsOf<'span'>, HTMLSpanElement, 'span'>

export const Badge = <Msg, R = never>(
  h: { readonly span: SpanElement<Msg, never> },
  input: VariantProps<typeof badgeVariants> & {
    readonly class?: string | undefined
    readonly element?: SpanElement<Msg, R> | undefined
  } = {},
) => {
  const element: SpanElement<Msg, R> = input.element ?? h.span
  return element.attrs({ 'data-slot': 'badge' }).class(cn(badgeVariants({ variant: input.variant }), input.class))
}

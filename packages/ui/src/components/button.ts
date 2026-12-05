import type { Html } from '@effect/ui/html'
import type { VariantProps } from 'class-variance-authority'

import { cn } from '../lib/utils'
import { buttonVariants } from './button.react'

type ButtonElement<Msg> = Html.Element<Msg, never, Html.EventsOf<'button'>, HTMLButtonElement, 'button'>

type ButtonInput = VariantProps<typeof buttonVariants> & {
  readonly class?: string | undefined
  readonly type?: 'button' | 'submit' | 'reset' | undefined
}

interface Styleable<Self> {
  attrs(attributes: { readonly [name: string]: string | undefined }): Self
  class(...tokens: ReadonlyArray<string>): Self
}

// Native buttons default to type="button"; an asChild consumer's own element is left untouched.
const decorate = <B extends Styleable<B>>(builder: B, input: ButtonInput, asChild: boolean): B =>
  builder
    .attrs({ 'data-slot': 'button', type: asChild ? input.type : (input.type ?? 'button') })
    .class(cn(buttonVariants({ variant: input.variant, size: input.size, className: input.class })))

// `element` is the Slot child of `asChild` (a link, say): any element builder; it is returned decorated.
export function Button<Msg>(h: { readonly button: ButtonElement<Msg> }, input?: ButtonInput): ButtonElement<Msg>
export function Button<Msg, El extends Styleable<El>>(
  h: { readonly button: ButtonElement<Msg> },
  input: ButtonInput & { readonly element: El },
): El
export function Button<Msg, El extends Styleable<El>>(
  h: { readonly button: ButtonElement<Msg> },
  input: ButtonInput & { readonly element?: El | undefined } = {},
) {
  return input.element === undefined ? decorate(h.button, input, false) : decorate(input.element, input, true)
}

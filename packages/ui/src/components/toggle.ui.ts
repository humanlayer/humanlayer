import type { Html } from '@effect/ui/html'
import { Toggle as KitToggle, type ToggleElement } from '@effect/ui-kit/Toggle'
import type { VariantProps } from 'class-variance-authority'

import { cn } from '../lib/utils'
import { toggleVariants } from './toggle'

export const Toggle = <Msg, R = never>(
  h: Html.H<Msg>,
  input: VariantProps<typeof toggleVariants> & {
    readonly pressed: boolean
    readonly disabled?: boolean | undefined
    readonly class?: string | undefined
    readonly onPressedChange?: ((pressed: boolean) => NoInfer<Msg> | undefined) | undefined
    readonly element?: ToggleElement<Msg, R> | undefined
  },
) =>
  KitToggle(h, {
    element: input.element,
    props: { pressed: input.pressed, disabled: input.disabled },
    onToggle: input.onPressedChange === undefined ? undefined : ({ pressed }) => input.onPressedChange?.(pressed),
  })
    .attrs({ 'data-slot': 'toggle', 'data-state': input.pressed ? 'on' : 'off' })
    .class(cn(toggleVariants({ variant: input.variant, size: input.size, className: input.class })))

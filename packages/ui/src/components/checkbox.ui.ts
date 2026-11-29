import type { Html } from '@effect/ui/html'
import { Checkbox as KitCheckbox } from '@effect/ui-kit/Checkbox'
import { Check, Minus } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

const stateOf = (checked: boolean | 'indeterminate') => {
  if (checked === 'indeterminate') {
    return 'indeterminate'
  }
  return checked ? 'checked' : 'unchecked'
}

// `Checkbox(h, { key, checked, onCheckedChange })`: a headless child, so it returns a child node (the caller cannot chain on it); the Radix pass-through props are explicit inputs. Several checkboxes under one parent need distinct `key`s.
export const Checkbox = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly checked: boolean | 'indeterminate'
    readonly disabled?: boolean | undefined
    readonly required?: boolean | undefined
    readonly name?: string | undefined
    readonly value?: string | undefined
    readonly id?: string | undefined
    readonly class?: string | undefined
    readonly ariaLabel?: string | undefined
    readonly ariaDescribedby?: string | undefined
    readonly ariaInvalid?: boolean | undefined
    readonly ariaHidden?: boolean | undefined
    readonly onCheckedChange?: ((checked: boolean) => NoInfer<Msg> | undefined) | undefined
    readonly onBlur?: (() => NoInfer<Msg> | undefined) | undefined
  },
) => {
  const state = stateOf(input.checked)
  const disabled = input.disabled === true ? '' : undefined
  return KitCheckbox(h, {
    key: input.key,
    props: {
      checked: input.checked === true,
      indeterminate: input.checked === 'indeterminate',
      disabled: input.disabled,
      required: input.required,
      name: input.name,
      value: input.value ?? 'on',
      id: input.id,
    },
    onEmit: { Toggled: ({ checked }) => input.onCheckedChange?.(checked) },
    view: (checkbox) => {
      const root = checkbox.root(
        h.button
          .attrs({
            'data-slot': 'checkbox',
            'data-state': state,
            'data-disabled': disabled,
            value: input.value ?? 'on',
            'aria-label': input.ariaLabel,
            'aria-describedby': input.ariaDescribedby,
            'aria-invalid': input.ariaInvalid === undefined ? undefined : String(input.ariaInvalid),
            'aria-hidden': input.ariaHidden === true ? 'true' : undefined,
          })
          .class(
            cn(
              'peer border-input dark:bg-input/30 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground dark:data-[state=checked]:bg-primary data-[state=checked]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground dark:data-[state=indeterminate]:bg-primary data-[state=indeterminate]:border-primary focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive size-4 shrink-0 rounded-none border shadow-xs transition-shadow outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50',
              input.class,
            ),
          )
          .children(
            ...(input.checked === false
              ? []
              : [
                  checkbox.indicator(
                    h.span
                      .attrs({ 'data-slot': 'checkbox-indicator', 'data-state': state, 'data-disabled': disabled })
                      .class('flex items-center justify-center text-current transition-none')
                      .style({ pointerEvents: 'none' })
                      .children(
                        input.checked === 'indeterminate'
                          ? Icon(h, 'Minus', Minus, { class: 'size-3.5' })
                          : Icon(h, 'Check', Check, { class: 'size-3.5' }),
                      ),
                  ),
                ]),
          ),
      )
      return input.onBlur === undefined ? root : root.on('blur', () => input.onBlur?.())
    },
  })
}

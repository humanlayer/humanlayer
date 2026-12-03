import type { Html } from '@effect/ui/html'
import { Switch as KitSwitch } from '@effect/ui-kit/Switch'

import { cn } from '../lib/utils'

// `Switch(h, { checked, onCheckedChange }).attr('id', 'x')`: returns the root button, so the caller chains attributes.
export const Switch = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly checked: boolean
    readonly disabled?: boolean | undefined
    readonly required?: boolean | undefined
    readonly name?: string | undefined
    readonly value?: string | undefined
    readonly class?: string | undefined
    readonly onCheckedChange?: ((checked: boolean) => NoInfer<Msg> | undefined) | undefined
  },
) => {
  const state = input.checked ? 'checked' : 'unchecked'
  const disabled = input.disabled === true ? '' : undefined
  return KitSwitch(h, {
    props: {
      checked: input.checked,
      disabled: input.disabled,
      required: input.required,
      name: input.name,
      value: input.value ?? 'on',
    },
    onToggle:
      input.onCheckedChange === undefined ? undefined : ({ checked }) => input.onCheckedChange?.(checked),
    view: (parts) =>
      parts
        .root(
          h.button
            .attrs({ 'data-slot': 'switch', 'data-state': state, 'data-disabled': disabled, value: input.value ?? 'on' })
            .class(
              cn(
                'peer data-[state=checked]:bg-primary data-[state=unchecked]:bg-input focus-visible:border-ring focus-visible:ring-ring/50 dark:data-[state=unchecked]:bg-input/80 inline-flex h-[1.15rem] w-8 shrink-0 cursor-pointer items-center rounded-none border border-transparent shadow-xs transition-[background-color,border-color,box-shadow,opacity] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50',
                input.class,
              ),
            )
            .children(
              parts.thumb(
                h.span
                  .attrs({ 'data-slot': 'switch-thumb', 'data-state': state, 'data-disabled': disabled })
                  .class(
                    cn(
                      'bg-background dark:data-[state=unchecked]:bg-foreground dark:data-[state=checked]:bg-primary-foreground pointer-events-none block size-4 rounded-none ring-0 transition-transform data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-0',
                    ),
                  ),
              ),
            ),
        ),
  })
}

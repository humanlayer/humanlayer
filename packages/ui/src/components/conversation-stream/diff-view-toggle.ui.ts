import type { Html } from '@effect/ui/html'

import { cn } from '../../lib/utils'
import { Button } from '../button.ui'
import { Icon } from '../../effect-ui/icon'
import { SquareSplitHorizontal, SquareSplitVertical } from 'lucide'

// `DiffViewToggle(h, { isSplitView, onToggle: ToggledDiffView(), unavailableTitle })`.
// With `unavailableTitle` the toggle stays focusable and shows it as its name and tooltip, but sends nothing.
export const DiffViewToggle = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly isSplitView: boolean
    readonly onToggle: NoInfer<Msg>
    readonly unavailableTitle?: string | undefined
  },
) => {
  const unavailable = input.unavailableTitle !== undefined && input.unavailableTitle !== ''
  const button = Button(h, {
    variant: 'ghost',
    size: 'sm',
    class: cn('h-8 w-8 p-0', unavailable ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'),
  })
    // aria-disabled rather than disabled, which drops pointer events and so the tooltip.
    .attrs({
      'aria-disabled': unavailable ? 'true' : undefined,
      title: input.unavailableTitle ?? (input.isSplitView ? 'Switch to inline view' : 'Switch to split view'),
    })
  return (unavailable ? button : button.on('click', input.onToggle)).children(
    input.isSplitView
      ? Icon(h, 'SquareSplitVertical', SquareSplitVertical, { class: 'h-4 w-4' })
      : Icon(h, 'SquareSplitHorizontal', SquareSplitHorizontal, { class: 'h-4 w-4' }),
  )
}

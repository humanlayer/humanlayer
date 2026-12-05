import type { Html } from '@effect/ui/html'

import { cn } from '../../lib/utils'
import type { CommentVisibility } from './comment-visibility'

const OPTIONS: { value: CommentVisibility; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'all', label: 'All' },
]

export const CommentVisibilityToggle = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly value: CommentVisibility
    readonly onChange: (value: CommentVisibility) => NoInfer<Msg> | undefined
  },
) =>
  h.div
    .attrs({ role: 'group', 'aria-label': 'Comment visibility' })
    .class('artifact-viewer-v2-visibility-toggle')
    .children(
      OPTIONS.map((option) =>
        h.button
          .key(option.value)
          .attrs({ type: 'button', 'aria-pressed': String(input.value === option.value) })
          .class(
            cn(
              'artifact-viewer-v2-visibility-toggle-option',
              input.value === option.value && 'artifact-viewer-v2-visibility-toggle-option-active',
            ),
          )
          .on('click', () => input.onChange(option.value))
          .children(option.label),
      ),
    )

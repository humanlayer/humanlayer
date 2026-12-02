import type { Html } from '@effect/ui/html'
import { ArrowUpDown } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { Button } from '../button.ui'

/** `path` groups the review by location; `recent` puts the agent's latest change first. */
export type DiffFileSort = 'path' | 'recent'

// `DiffFileSortToggle(h, { sort, onSortChange: (sort) => Msg, class? })`: the icon never changes and the text names the order in use now.
export const DiffFileSortToggle = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly sort: DiffFileSort
    readonly onSortChange: (sort: DiffFileSort) => Msg
    readonly class?: string | undefined
  },
) => {
  const recent = input.sort === 'recent'
  return Button(h, { type: 'button', variant: 'ghost', size: 'sm', class: input.class ?? 'h-8 gap-1 px-1.5' })
    .attrs({
      'aria-pressed': String(recent),
      'aria-label': recent
        ? 'Files ordered by latest change. Order by path instead'
        : 'Files ordered by path. Order by latest change instead',
      title: recent ? 'Ordered by latest change' : 'Ordered by path',
    })
    .on('click', input.onSortChange(recent ? 'path' : 'recent'))
    .children(Icon(h, 'ArrowUpDown', ArrowUpDown, { class: 'size-3.5' }), h.span.class('text-xs').children(recent ? 'Recent' : 'Path'))
}

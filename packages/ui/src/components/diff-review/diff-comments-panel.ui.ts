import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { X } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { cn } from '../../lib/utils'
import { Button } from '../button.ui'
import { Tabs, TabsList, TabsRoot, TabsTrigger } from '../tabs.ui'
import type { DiffCommentsPanelFilter } from './diff-comments-panel'

const FILTER_TABS = [{ value: 'unresolved' }, { value: 'all' }]

// `DiffCommentsPanel(h, { key?, filter, onFilterChange: (filter) => Msg, unresolvedCount, totalCount, onClose?: Msg, class?, children })`.
// `children` are the thread cards, drawn only when there is something to show. It draws a `Tabs` owner, so give it a `key` when a view draws more than one.
export const DiffCommentsPanel = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly filter: DiffCommentsPanelFilter
    readonly onFilterChange: (filter: DiffCommentsPanelFilter) => Msg
    readonly unresolvedCount: number
    readonly totalCount: number
    readonly onClose?: Msg | undefined
    readonly class?: string | undefined
    readonly children?: C | undefined
  },
) => {
  const body = () => {
    if (input.totalCount === 0) {
      return h.p
        .class('px-2 py-4 text-center text-xs text-muted-foreground')
        .children('No comments yet. Select lines in the diff to leave one.')
    }
    if (input.filter === 'unresolved' && input.unresolvedCount === 0) {
      return h.div
        .class('flex flex-col items-center gap-2 px-2 py-4 text-center text-xs text-muted-foreground')
        .children(
          h.span.children('No unresolved comments.'),
          Button(h, { type: 'button', variant: 'secondary', size: 'sm' })
            .on('click', input.onFilterChange('all'))
            .children(`Show all (${input.totalCount})`),
        )
    }
    return input.children
  }
  return h.div
    .attrs({ 'data-diff-comments-panel': 'true', role: 'region', 'aria-label': 'Diff comments' })
    .class(cn('flex h-full min-h-0 flex-col overflow-hidden bg-foreground/3', input.class))
    .children(
      h.div.class('flex h-9 shrink-0 items-center gap-2 pl-3 pr-1').children(
        h.span
          .class('min-w-0 flex-1 truncate text-xs font-medium uppercase tracking-wide text-muted-foreground')
          .children('Comments'),
        Tabs(h, {
          key: input.key,
          props: { value: input.filter, tabs: FILTER_TABS, variant: 'underline' },
          onEmit: { Selected: ({ value }) => input.onFilterChange(value === 'all' ? 'all' : 'unresolved') },
          view: (tabs) =>
            TabsRoot(h, tabs, { class: 'h-full shrink-0 gap-0' }).children(
              TabsList(h, tabs, {
                variant: 'underline',
                class:
                  "relative gap-1 after:absolute after:inset-x-0 after:bottom-0 after:z-0 after:h-0.5 after:bg-border/60 after:content-['']",
              }).children(
                TabsTrigger(h, tabs, { value: 'unresolved', class: 'relative z-10 flex-none px-2 text-xs' }).children(
                  `Unresolved (${input.unresolvedCount})`,
                ),
                TabsTrigger(h, tabs, { value: 'all', class: 'relative z-10 flex-none px-2 text-xs' }).children(
                  `All (${input.totalCount})`,
                ),
              ),
            ),
        }),
        input.onClose !== undefined &&
          Button(h, { type: 'button', variant: 'ghost', size: 'icon', class: 'size-6 shrink-0' })
            .on('click', input.onClose)
            .attrs({ 'aria-label': 'Hide comments panel', title: 'Hide comments panel' })
            .children(Icon(h, 'X', X, { class: 'size-3.5' })),
      ),
      h.div
        .attrs({ 'data-diff-comments-scroll-container': 'true' })
        .class('flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3')
        .children(body()),
    )
}

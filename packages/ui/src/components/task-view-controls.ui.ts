import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'
import { Switch } from './switch.ui'
import { UserMultiSelect } from './user-multi-select.ui'
import type { UserOption } from './user-multi-select'

export type TaskViewLayout = 'list' | 'board'
export type TaskViewMode = 'mine' | 'everything'

const CHOICE_GROUP_CLASS =
  "relative flex gap-3.5 after:absolute after:inset-x-0 after:bottom-0 after:z-0 after:h-0.5 after:bg-border/60 after:content-['']"

// React's `useId` made this per instance; a caller that draws two rows on one page passes its own.
const DEFAULT_GROUPED_SWITCH_ID = 'task-view-controls-grouped'

const TaskViewChoice = <Msg>(
  h: Html.H<Msg>,
  input: { readonly active: boolean; readonly label: string; readonly onClick: Msg },
) =>
  h.button
    .attrs({ type: 'button', 'aria-pressed': String(input.active) })
    .class(
      cn(
        'relative z-10 inline-flex h-8 cursor-pointer items-center px-0.5 text-xs uppercase tracking-wider transition-colors',
        input.active
          ? 'text-foreground after:absolute after:inset-x-0.5 after:bottom-0 after:h-0.5 after:bg-[var(--terminal-accent)] after:content-[""]'
          : 'text-muted-foreground hover:text-foreground',
      ),
    )
    .on('click', input.onClick)
    .children(input.label)

/**
 * Pure, controlled control row for the Tasks surface: `TaskViewControls(h, { layout, mode, selectedIds, users, taskCount, grouped, onLayoutChange, onModeChange, onSelectionChange, onGroupedChange })`.
 * The callbacks return the caller's messages. The owner picker is a child component, so a caller that draws two rows needs no key (each is under its own parent element).
 */
export const TaskViewControls = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly layout: TaskViewLayout
    readonly mode: TaskViewMode
    readonly selectedIds: ReadonlySet<string>
    readonly users: ReadonlyArray<UserOption>
    readonly taskCount: number
    readonly grouped: boolean
    readonly groupedSwitchId?: string | undefined
    readonly onLayoutChange: (layout: TaskViewLayout) => Msg
    readonly onModeChange: (mode: TaskViewMode) => Msg
    readonly onSelectionChange: (selectedIds: Set<string>) => Msg
    readonly onGroupedChange: (grouped: boolean) => Msg
  },
) => {
  const isMine = input.mode === 'mine'
  const groupedSwitchId = input.groupedSwitchId ?? DEFAULT_GROUPED_SWITCH_ID

  return h.div
    .class('flex h-[57px] items-center gap-7 px-4 py-3')
    .style({ borderBottom: '1px solid var(--terminal-border)' })
    .children(
      h.div
        .class(CHOICE_GROUP_CLASS)
        .children(
          TaskViewChoice(h, {
            active: input.layout === 'list',
            label: 'List',
            onClick: input.onLayoutChange('list'),
          }).key('list'),
          TaskViewChoice(h, {
            active: input.layout === 'board',
            label: 'Board',
            onClick: input.onLayoutChange('board'),
          }).key('board'),
        ),
      h.div
        .class(CHOICE_GROUP_CLASS)
        .children(
          TaskViewChoice(h, {
            active: !isMine,
            label: 'Everything',
            onClick: input.onModeChange('everything'),
          }).key('everything'),
          TaskViewChoice(h, { active: isMine, label: 'Mine', onClick: input.onModeChange('mine') }).key('mine'),
        ),
      !isMine &&
        UserMultiSelect(h, {
          props: {
            users: input.users,
            selectedIds: [...input.selectedIds],
            placeholder: 'Filter Users',
            class: 'h-8 min-w-[152px]',
          },
          onEmit: { ChangedSelection: ({ selectedIds }) => input.onSelectionChange(new Set(selectedIds)) },
        }),
      input.layout === 'list' &&
        h.label
          .attrs({ for: groupedSwitchId })
          .class('flex cursor-pointer items-center gap-2 text-xs uppercase tracking-wider')
          .children(
            Switch(h, { checked: input.grouped, onCheckedChange: input.onGroupedChange }).attr('id', groupedSwitchId),
            h.span.children('Grouped'),
          ),
      h.div
        .class('ml-auto text-xs uppercase tracking-wider')
        .style({ color: 'var(--terminal-fg-dim)' })
        .children(`${input.taskCount} task${input.taskCount !== 1 ? 's' : ''}`),
    )
}

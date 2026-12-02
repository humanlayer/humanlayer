import type { Html } from '@effect/ui/html'
import { CircleCheckBig, CircleDashed, Clock } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'

export type TodoStatus = 'pending' | 'in_progress' | 'completed'

export interface Todo {
  id?: string
  content: string
  status: TodoStatus
  activeForm?: string
}

const iconClasses = 'w-3 h-3 align-middle relative top-[1px]'

const statusIcon = <Msg>(h: Html.H<Msg>, status: TodoStatus) => {
  switch (status) {
    case 'in_progress':
      return Icon(h, 'Clock', Clock, { class: cn(iconClasses, 'text-[var(--terminal-warning)]') })
    case 'pending':
      return Icon(h, 'CircleDashed', CircleDashed, { class: cn(iconClasses, 'text-[var(--terminal-fg-dim)]') })
    case 'completed':
      return Icon(h, 'CircleCheckBig', CircleCheckBig, { class: cn(iconClasses, 'text-[var(--terminal-success)]') })
  }
}

// Call: `TodoWidget(h, { todos, class: 'h-full' })`; chain extra attributes on the result.
export const TodoWidget = <Msg>(
  h: Html.H<Msg>,
  input: { readonly todos: ReadonlyArray<Todo>; readonly class?: string | undefined },
) => {
  const { todos } = input
  const completedCount = todos.filter((todo) => todo.status === 'completed').length
  const pendingCount = todos.filter((todo) => todo.status === 'pending').length

  return h.div.class(cn('flex flex-col h-full', input.class)).children(
    h.hgroup
      .class('flex flex-col gap-1 mb-2 flex-shrink-0')
      .children(
        h.h2.class('text-md font-bold text-muted-foreground').children('TODOs'),
        h.small.children(`${completedCount}`, ' completed, ', `${pendingCount}`, ' pending'),
      ),
    h.div
      .class('flex-1 overflow-y-auto min-h-0 pr-1')
      .children(
        h.ul.class('text-sm space-y-2').children(
          todos.map((todo, index) =>
            h.li
              .key(todo.id ?? String(index))
              .class('flex gap-2 items-start')
              .children(
                h.span.class('flex-shrink-0 mt-0.5').children(statusIcon(h, todo.status)),
                h.span.class('whitespace-pre-line font-mono break-words').children(todo.content),
              ),
          ),
        ),
        todos.length === 0 && h.div.class('text-muted-foreground text-sm').children('No tasks yet'),
      ),
  )
}

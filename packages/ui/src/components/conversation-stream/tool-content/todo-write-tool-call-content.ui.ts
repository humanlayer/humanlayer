import type { Html } from '@effect/ui/html'
import { Circle, CircleCheck, Clock } from 'lucide'

import { Icon } from '../../../effect-ui/icon'
import { StatusBadge } from '../status-badge.ui'
import type { TodoItem, TodoWriteToolInput, ToolCallContentProps } from '../types'
import { getApprovalStatusColor } from '../utils/formatters'

const getWindowedTodos = (todos: ReadonlyArray<TodoItem>) => {
  const totalCount = todos.length

  if (totalCount === 0) {
    return { windowedTodos: [] as ReadonlyArray<TodoItem>, windowStart: 0, windowEnd: 0 }
  }

  if (totalCount <= 5) {
    return { windowedTodos: todos, windowStart: 0, windowEnd: totalCount }
  }

  let focusIndex = todos.findIndex((t) => t.status === 'in_progress')

  if (focusIndex === -1) {
    for (let i = todos.length - 1; i >= 0; i--) {
      const todo = todos[i]
      if (todo && todo.status === 'completed') {
        focusIndex = i
        break
      }
    }
  }

  if (focusIndex === -1) {
    return { windowedTodos: todos.slice(0, 5), windowStart: 0, windowEnd: 5 }
  }

  const start = Math.max(0, Math.min(focusIndex - 2, totalCount - 5))
  return { windowedTodos: todos.slice(start, start + 5), windowStart: start, windowEnd: Math.min(start + 5, totalCount) }
}

const rowClass = (status: TodoItem['status']) => {
  switch (status) {
    case 'completed':
      return 'text-sm flex items-start gap-1 text-muted-foreground opacity-60'
    case 'in_progress':
      return 'text-sm flex items-start gap-1 text-foreground'
    default:
      return 'text-sm flex items-start gap-1 text-muted-foreground'
  }
}

const taskIcon = <Msg>(h: Html.H<Msg>, status: TodoItem['status']) => {
  switch (status) {
    case 'completed':
      return Icon(h, 'CircleCheck', CircleCheck, { class: 'w-3 h-3 text-[var(--terminal-success)]' })
    case 'in_progress':
      return Icon(h, 'Clock', Clock, { class: 'w-3 h-3 text-[var(--terminal-warning)]' })
    case 'pending':
      return Icon(h, 'Circle', Circle, { class: 'w-3 h-3 text-[var(--terminal-fg-dim)]' })
  }
}

export const TodoWriteToolCallContent = <Msg>(h: Html.H<Msg>, input: ToolCallContentProps<TodoWriteToolInput>) => {
  const { toolInput, approvalStatus, isGroupItem } = input
  const approvalStatusColor = getApprovalStatusColor(approvalStatus)
  const statusColor = isGroupItem && !approvalStatusColor ? 'text-[var(--terminal-accent)]' : approvalStatusColor

  const todos = Array.isArray(toolInput.todos) ? toolInput.todos : []
  const completed = todos.filter((t) => t.status === 'completed').length
  const pending = todos.filter((t) => t.status === 'pending').length
  const totalCount = todos.length
  const currentTask = todos.find((t) => t && t.status === 'in_progress')
  const { windowedTodos, windowStart, windowEnd } = getWindowedTodos(todos)

  return h.div
    .class('flex flex-col gap-1')
    .children(
      h.div
        .class('flex items-start justify-between w-full')
        .children(
          h.div
            .class('flex-1')
            .children(
              h.div
                .class('flex items-baseline gap-2')
                .children(
                  h.span.class(`text-sm font-semibold ${statusColor || ''}`).children('Update TODOs'),
                  h.span.class('text-sm text-muted-foreground').children(`${completed} completed, ${pending} pending`),
                ),
              currentTask
                ? h.div.class('mt-1 font-mono text-sm text-muted-foreground').children(currentTask.activeForm)
                : null,
            ),
          h.div.class('ml-4').children(StatusBadge(h, { status: approvalStatus })),
        ),
      h.div.class('ml-4 mt-1 space-y-1').children(
        windowedTodos.map((todo, index) =>
          h.div
            .key(String(windowStart + index))
            .class(rowClass(todo.status))
            .children(
              taskIcon(h, todo.status),
              h.span.class(todo.status === 'completed' ? 'line-through' : '').children(todo.content),
            ),
        ),
      ),
      totalCount > 5
        ? h.div
            .class('text-sm text-muted-foreground ml-4')
            .children(
              `Showing ${windowStart + 1}-${windowEnd} of ${totalCount} • Press `,
              h.kbd.children('i'),
              ' to view all',
            )
        : null,
    )
}

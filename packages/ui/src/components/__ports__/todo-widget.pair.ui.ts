import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import type { Todo } from '../todo-widget'
import { TodoWidget } from '../todo-widget.ui'

const TODOS: ReadonlyArray<Todo> = [
  { id: '1', content: 'Research existing implementation', status: 'completed' },
  { id: '2', content: 'Extract EventIcon component', status: 'completed' },
  { id: '3', content: 'Create TodoWidget pure component', status: 'in_progress' },
  { id: '4', content: 'Extract VerticalMinimap', status: 'pending' },
  { id: '5', content: 'Create SidebarWidget wrapper', status: 'pending' },
  {
    content: 'A very long todo item without an id that should wrap onto several lines to show how overflow text is handled',
    status: 'in_progress',
  },
]

const box = <Msg>(h: Html.H<Msg>) => h.div.class('w-[300px] h-[400px] border rounded-lg p-3')

export const TodoWidgetPairDemo = Html.component({
  name: 'TodoWidgetPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => box(h).children(TodoWidget(h, { todos: TODOS })),
})

export const TodoWidgetEmptyPairDemo = Html.component({
  name: 'TodoWidgetEmptyPairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => box(h).children(TodoWidget(h, { todos: [], class: 'opacity-90' })),
})

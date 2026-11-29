import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { TaskViewControls } from '../task-view-controls.ui'

const User = Schema.Struct({ id: Schema.String, name: Schema.String, initials: Schema.optional(Schema.String) })

const Layout = Schema.Literals(['list', 'board'])
const Mode = Schema.Literals(['mine', 'everything'])

const TaskViewControlsDemoMessage = UiSchema.TaggedEnum({
  ChangedLayout: { layout: Layout },
  ChangedMode: { mode: Mode },
  ChangedSelection: { selectedIds: Schema.Array(Schema.String) },
  ChangedGrouped: { grouped: Schema.Boolean },
})

// The demo owns the state the caller owned in production: the props seed it.
export const TaskViewControlsPairDemo = Html.component({
  name: 'TaskViewControlsPairDemo',
  props: Schema.Struct({
    layout: Layout,
    mode: Mode,
    selectedIds: Schema.Array(Schema.String),
    users: Schema.Array(User),
    taskCount: Schema.Number,
    grouped: Schema.Boolean,
  }),
  model: Schema.Struct({
    layout: Layout,
    mode: Mode,
    selectedIds: Schema.Array(Schema.String),
    grouped: Schema.Boolean,
  }),
  message: TaskViewControlsDemoMessage,
}).make({
  init: ($) => ({
    layout: $.props.layout,
    mode: $.props.mode,
    selectedIds: $.props.selectedIds,
    grouped: $.props.grouped,
  }),
  update: {
    ChangedLayout: ($, { layout }) => $.evolve({ layout }),
    ChangedMode: ($, { mode }) => $.evolve({ mode }),
    ChangedSelection: ($, { selectedIds }) => $.evolve({ selectedIds }),
    ChangedGrouped: ($, { grouped }) => $.evolve({ grouped }),
  },
  view: (h, model) =>
    TaskViewControls(h, {
      layout: model.layout,
      mode: model.mode,
      selectedIds: new Set(model.selectedIds),
      users: h.props.users,
      taskCount: h.props.taskCount,
      grouped: model.grouped,
      onLayoutChange: (layout) => TaskViewControlsDemoMessage.ChangedLayout({ layout }),
      onModeChange: (mode) => TaskViewControlsDemoMessage.ChangedMode({ mode }),
      onSelectionChange: (selectedIds) => TaskViewControlsDemoMessage.ChangedSelection({ selectedIds: [...selectedIds] }),
      onGroupedChange: (grouped) => TaskViewControlsDemoMessage.ChangedGrouped({ grouped }),
    }),
})

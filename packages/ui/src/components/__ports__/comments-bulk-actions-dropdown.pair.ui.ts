import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CommentsBulkActionsDropdownView } from '../comments-bulk-actions-dropdown.ui'

export const CommentsBulkActionsPairDemo = Html.component({
  name: 'CommentsBulkActionsPairDemo',
  props: Schema.Struct({
    threadCount: Schema.Number,
    canSendToAgent: Schema.Boolean,
    canResolveAll: Schema.Boolean,
    class: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({ picked: Schema.String }),
  message: UiSchema.TaggedEnum({ PickedAction: { action: Schema.String } }),
}).make({
  init: () => ({ picked: '' }),
  update: { PickedAction: ($, { action }) => $.evolve({ picked: action }) },
  view: (h, model) =>
    h.div.class('flex flex-col gap-2 p-4').children(
      h.div.class(h.props.threadCount === 0 ? 'flex' : undefined).children(CommentsBulkActionsDropdownView(h, {
        parent: h.div.class('flex'),
        state: {
          threadCount: h.props.threadCount,
          canSendToAgent: h.props.canSendToAgent,
          canResolveAll: h.props.canResolveAll,
        },
        class: h.props.class,
        onPicked: (action) => ({ _tag: 'PickedAction', action }),
      })),
      h.p.class('text-xs text-muted-foreground').children(`Picked: ${model.picked}`),
    ),
})

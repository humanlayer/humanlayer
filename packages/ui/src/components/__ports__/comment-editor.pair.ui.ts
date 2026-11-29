import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CommentEditor, CommentEditorProps } from '../comment-editor.ui'

// The parent of the editor: it owns the draft, as the comment wrappers do.
export const CommentEditorPairDemo = Html.component({
  name: 'CommentEditorPairDemo',
  props: Schema.Struct({ ...CommentEditorProps.fields, initialValue: Schema.String }),
  model: Schema.Struct({ draft: Schema.String, submitted: Schema.String }),
  message: UiSchema.TaggedEnum({
    TypedInEditor: { value: Schema.String },
    SubmittedEditor: { contentText: Schema.String },
    CancelledEditor: {},
    DiscardedEditor: {},
  }),
}).make({
  init: ($) => $.set({ draft: $.props.initialValue, submitted: '' }),
  update: {
    TypedInEditor: ($, { value }) => $.evolve({ draft: value }),
    SubmittedEditor: ($, { contentText }) => $.evolve({ submitted: contentText, draft: '' }),
    CancelledEditor: ($) => $.model,
    DiscardedEditor: ($) => $.evolve({ draft: '' }),
  },
  view: (h, model) =>
    h.div.class('w-80 border border-border bg-card').children(
      CommentEditor(h, {
        props: {
          value: model.draft,
          placeholder: h.props.placeholder,
          autoFocus: h.props.autoFocus,
          showDiscard: h.props.showDiscard,
          currentUserDisplayName: h.props.currentUserDisplayName,
          currentUserAvatarUrl: h.props.currentUserAvatarUrl,
          variant: h.props.variant,
          disabled: h.props.disabled,
          error: h.props.error,
        },
        onEmit: {
          Typed: ({ value }) => ({ _tag: 'TypedInEditor', value }),
          Submitted: ({ contentText }) => ({ _tag: 'SubmittedEditor', contentText }),
          Cancelled: () => ({ _tag: 'CancelledEditor' }),
          Discarded: () => ({ _tag: 'DiscardedEditor' }),
        },
      }),
    ),
})

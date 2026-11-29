import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { clearDraftField, draftFieldStream, readDraft, writeDraftField } from '../hooks/use-draft-field.ui'
import { draftSessionStorageKeys } from '../lib/draft-session-storage-keys'
import { CommentEditor } from './comment-editor.ui'

export const PendingCommentAnchorSchema = Schema.Struct({
  commentedUponBlockText: Schema.String,
  previousBlockText: Schema.NullOr(Schema.String),
  nextBlockText: Schema.NullOr(Schema.String),
})

export const NewCommentFormProps = Schema.Struct({
  /** Artifact this new comment belongs to: scopes the persisted draft. */
  artifactId: Schema.String,
  pendingCommentAnchor: Schema.optional(PendingCommentAnchorSchema),
  /** React's `onCancelHighlight !== undefined`: shows the discard button. */
  canCancelHighlight: Schema.optional(Schema.Boolean),
  currentUserDisplayName: Schema.optional(Schema.String),
})

export const NewCommentFormEvents = UiSchema.TaggedEnum({
  // The parent decides whether it accepts the comment. When it does, it clears the draft with
  // `clearNewCommentDraft(artifactId)` and closes the highlight; when it refuses, it does nothing and the draft stays.
  Submitted: {
    contentText: Schema.String,
    contentJson: Schema.String,
    anchor: Schema.optional(PendingCommentAnchorSchema),
  },
  // Soft close (Escape, Cancel): the draft is kept. Also sent after a discard, whose draft the form already cleared.
  CancelledHighlight: {},
})

const NewCommentFormMessage = UiSchema.TaggedEnum({
  ChangedDraft: { value: Schema.String },
  TypedDraft: { value: Schema.String },
  SubmittedEditor: { contentText: Schema.String, contentJson: Schema.String },
  CancelledEditor: {},
  DiscardedEditor: {},
  PressedEscape: {},
})

const draftKey = (artifactId: string) => draftSessionStorageKeys.newComment(artifactId)

// What `draft.clear()` did, for the parent that accepted a submitted comment.
export const clearNewCommentDraft = (artifactId: string) => clearDraftField(draftKey(artifactId))

const WriteDraft = Command.make(
  'ui/WriteNewCommentDraft',
  { args: { key: Schema.String, value: Schema.String } },
  ({ key, value }) =>
    Effect.sync(() => {
      writeDraftField(key, value)
      return Component.noop
    }),
)

const DiscardDraft = Command.make('ui/DiscardNewCommentDraft', { args: { key: Schema.String } }, ({ key }) =>
  Effect.sync(() => {
    clearDraftField(key)
    return Component.noop
  }),
)

// Scrolls the textarea with the wheel wherever the pointer is over the form, as the React effect's non-passive listener did.
const ForwardWheelToTextarea = Mount.makeStream('ForwardWheelToTextarea', {}, (node: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const handler = (event: WheelEvent) => {
          event.preventDefault()
          event.stopPropagation()
          const textarea = node.querySelector('textarea')
          if (textarea) {
            textarea.scrollTop += event.deltaY
          }
        }
        node.addEventListener('wheel', handler, { passive: false })
        return handler
      }),
      (handler) => Effect.sync(() => node.removeEventListener('wheel', handler)),
    ),
  ).pipe(Stream.map(() => Component.noop)),
)

// Draw it as `NewCommentForm(h, { props: { artifactId, pendingCommentAnchor, canCancelHighlight, currentUserDisplayName }, onEmit })`.
// The draft lives in sessionStorage under the artifact's key and is shared with every reader of that key.
export const NewCommentForm = Html.component({
  name: 'NewCommentForm',
  props: NewCommentFormProps,
  model: Schema.Struct({ draft: Schema.String }),
  message: NewCommentFormMessage,
  events: NewCommentFormEvents,
}).make({
  init: ($) => $.set({ draft: readDraft(draftKey($.props.artifactId)) }),
  update: {
    ChangedDraft: ($, { value }) => $.evolve({ draft: value }),
    TypedDraft: ($, { value }) =>
      $.evolve({ draft: value }).run(WriteDraft.make({ key: draftKey($.props.artifactId), value })),
    SubmittedEditor: ($, { contentText, contentJson }) =>
      $.emit(NewCommentFormEvents.Submitted({ contentText, contentJson, anchor: $.props.pendingCommentAnchor })),
    CancelledEditor: ($) => $.emit(NewCommentFormEvents.CancelledHighlight()),
    DiscardedEditor: ($) =>
      $.evolve({ draft: '' })
        .run(DiscardDraft.make({ key: draftKey($.props.artifactId) }))
        .emit(NewCommentFormEvents.CancelledHighlight()),
    PressedEscape: ($) => $.emit(NewCommentFormEvents.CancelledHighlight()),
  },
  subscriptions: ($) => [
    Subscription.make('draft', [draftKey($.props.artifactId)], ([key]) =>
      draftFieldStream(key).pipe(Stream.map((value) => NewCommentFormMessage.ChangedDraft({ value }))),
    ),
  ],
  view: (h, model) => {
    const { pendingCommentAnchor, canCancelHighlight = false, currentUserDisplayName } = h.props
    return h.div
      .class('rounded-md border overflow-hidden bg-card')
      .on(
        'keydown',
        ({ key }) =>
          key === 'Escape' && pendingCommentAnchor !== undefined ? NewCommentFormMessage.PressedEscape() : undefined,
        {
          preventDefault: true,
        },
      )
      .onMount(ForwardWheelToTextarea())
      .children(
        CommentEditor(h, {
          props: {
            value: model.draft,
            placeholder: pendingCommentAnchor ? 'Add comment...' : 'Leave a comment...',
            autoFocus: pendingCommentAnchor !== undefined,
            showDiscard: canCancelHighlight,
            currentUserDisplayName,
          },
          onEmit: {
            Typed: ({ value }) => NewCommentFormMessage.TypedDraft({ value }),
            Submitted: ({ contentText, contentJson }) =>
              NewCommentFormMessage.SubmittedEditor({ contentText, contentJson }),
            Cancelled: () => NewCommentFormMessage.CancelledEditor(),
            Discarded: () => NewCommentFormMessage.DiscardedEditor(),
          },
        }),
      )
  },
})

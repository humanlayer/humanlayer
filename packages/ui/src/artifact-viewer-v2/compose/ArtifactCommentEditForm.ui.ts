import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Effect, Schema, Stream } from 'effect'

import { CommentEditor } from '../../components/comment-editor.ui'
import { opaque } from '../../effect-ui/opaque'
import { clearDraftField, draftFieldStream, readDraft, writeDraftField } from '../../hooks/use-draft-field.ui'
import { draftSessionStorageKeys } from '../../lib/draft-session-storage-keys'

type ContentJson = ArtifactComment['content_json']

interface EditSubmission {
  readonly commentId: string
  readonly contentText: string
  readonly contentJson: ContentJson
}

type SubmitEdit = (input: EditSubmission) => Promise<boolean>

export const ArtifactCommentEditFormProps = Schema.Struct({
  commentId: Schema.String,
  initialText: Schema.String,
  contentJson: opaque<ContentJson>(),
  editing: Schema.Boolean,
  pending: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  // It answers whether the edit was saved, which only a callback can say; the form stays open when it was not.
  onSubmit: opaque<SubmitEdit>(),
})

export const ArtifactCommentEditFormEvents = UiSchema.TaggedEnum({
  // The "edit in progress" mark was clicked.
  RequestedStartEditing: {},
  // Cancel, Escape, or an edit that was saved.
  RequestedCancel: {},
  // The submit started, and how it ended: `saved` is false when the callback rejected or answered false. The owner keeps the pending and error state.
  StartedSubmit: {},
  FinishedSubmit: { saved: Schema.Boolean },
})

const ArtifactCommentEditFormMessage = UiSchema.TaggedEnum({
  TypedInEditor: { value: Schema.String },
  SubmittedEditor: { contentText: Schema.String },
  CancelledEditor: {},
  DiscardedEditor: {},
  ClickedDraftMark: {},
  ChangedStoredDraft: { value: Schema.String },
  CompletedSubmitEdit: { saved: Schema.Boolean, contentText: Schema.String },
})

// The "edit in progress" mark: `ArtifactCommentEditDraftMark(h, { onEdit: () => msg })`.
export const ArtifactCommentEditDraftMark = <Msg>(
  h: Html.H<Msg>,
  input: { readonly onEdit: () => NoInfer<Msg> | undefined },
) =>
  h.button
    .attr('type', 'button')
    .class('artifact-viewer-v2-comment-edit-draft')
    .on('click', () => input.onEdit())
    .children('edit in progress')

const WriteEditDraft = Command.make(
  'ui/WriteEditDraft',
  { args: { key: Schema.String, value: Schema.String } },
  ({ key, value }) =>
    Effect.sync(() => {
      writeDraftField(key, value)
      return Component.noop
    }),
)

const ClearEditDraft = Command.make('ui/ClearEditDraft', { args: { key: Schema.String } }, ({ key }) =>
  Effect.sync(() => {
    clearDraftField(key)
    return Component.noop
  }),
)

// A rejected promise keeps the form open, as an answer of `false` does.
const SubmitEdit = Command.make(
  'ui/SubmitEdit',
  {
    args: {
      submission: opaque<EditSubmission>(),
      onSubmit: opaque<SubmitEdit>(),
    },
  },
  ({ submission, onSubmit }) =>
    Effect.tryPromise(() => onSubmit(submission)).pipe(
      Effect.match({
        onSuccess: (saved) =>
          ArtifactCommentEditFormMessage.CompletedSubmitEdit({ saved, contentText: submission.contentText }),
        onFailure: () =>
          ArtifactCommentEditFormMessage.CompletedSubmitEdit({ saved: false, contentText: submission.contentText }),
      }),
    ),
)

// The inline editor for one comment. It stays mounted while `editing` is false so the typed text survives; it then draws the "edit in progress" mark when a draft is stored, and nothing otherwise.
// Draw it as `ArtifactCommentEditForm(h, { key: commentId, props: {...}, onEmit: { RequestedStartEditing: () => msg, RequestedCancel: () => msg } })`.
export const ArtifactCommentEditForm = Html.component({
  name: 'ArtifactCommentEditForm',
  props: ArtifactCommentEditFormProps,
  model: Schema.Struct({ value: Schema.String, draft: Schema.String }),
  message: ArtifactCommentEditFormMessage,
  events: ArtifactCommentEditFormEvents,
  restore: false,
}).make({
  init: ({ props }) => {
    const draft = readDraft(draftSessionStorageKeys.edit(props.commentId))
    return { value: draft || props.initialText, draft }
  },
  update: {
    TypedInEditor: ($, { value }) =>
      $.evolve({ value }).run(WriteEditDraft.make({ key: draftSessionStorageKeys.edit($.props.commentId), value })),
    SubmittedEditor: ($, { contentText }) =>
      $.run(
        SubmitEdit.make({
          submission: { commentId: $.props.commentId, contentText, contentJson: $.props.contentJson },
          onSubmit: $.props.onSubmit,
        }),
      ).emit(ArtifactCommentEditFormEvents.StartedSubmit()),
    CancelledEditor: ($) =>
      $.props.pending
        ? $.model
        : $.evolve({ value: $.props.initialText })
            .run(ClearEditDraft.make({ key: draftSessionStorageKeys.edit($.props.commentId) }))
            .emit(ArtifactCommentEditFormEvents.RequestedCancel()),
    // No discard button is drawn in this variant.
    DiscardedEditor: ($) => $.model,
    ClickedDraftMark: ($) => $.emit(ArtifactCommentEditFormEvents.RequestedStartEditing()),
    ChangedStoredDraft: ($, { value }) => $.evolve({ draft: value }),
    CompletedSubmitEdit: ($, { saved, contentText }) =>
      saved
        ? $.evolve({ value: contentText })
            .run(ClearEditDraft.make({ key: draftSessionStorageKeys.edit($.props.commentId) }))
            .emit(
              ArtifactCommentEditFormEvents.FinishedSubmit({ saved: true }),
              ArtifactCommentEditFormEvents.RequestedCancel(),
            )
        : $.emit(ArtifactCommentEditFormEvents.FinishedSubmit({ saved: false })),
  },
  subscriptions: ({ props }) => [
    Subscription.make('stored-draft', [draftSessionStorageKeys.edit(props.commentId)], ([key]) =>
      draftFieldStream(key).pipe(
        Stream.map((value) => ArtifactCommentEditFormMessage.ChangedStoredDraft({ value })),
      ),
    ),
  ],
  view: (h, model) => {
    if (!h.props.editing) {
      if (model.draft.trim() === '') {
        return h.text('')
      }
      return ArtifactCommentEditDraftMark(h, { onEdit: () => ArtifactCommentEditFormMessage.ClickedDraftMark() })
    }
    return h.div.class('contents').attr('data-artifact-comment-editing', 'true').children(
      CommentEditor(h, {
        props: {
          value: model.value,
          autoFocus: true,
          variant: 'inline-edit',
          disabled: h.props.pending,
          error: h.props.error,
        },
        onEmit: {
          Typed: ({ value }) => ArtifactCommentEditFormMessage.TypedInEditor({ value }),
          Submitted: ({ contentText }) => ArtifactCommentEditFormMessage.SubmittedEditor({ contentText }),
          Cancelled: () => ArtifactCommentEditFormMessage.CancelledEditor(),
          Discarded: () => ArtifactCommentEditFormMessage.DiscardedEditor(),
        },
      }),
    )
  },
})

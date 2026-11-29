import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { CommentEditor } from '../../components/comment-editor.ui'
import { opaque } from '../../effect-ui/opaque'
import { clearDraftField, draftFieldStream, readDraft, writeDraftField } from '../../hooks/use-draft-field.ui'
import { draftSessionStorageKeys } from '../../lib/draft-session-storage-keys'

export const ReplyComposerProps = Schema.Struct({
  /** The root comment this reply belongs to; scopes the persisted draft. */
  rootCommentId: Schema.String,
  /** Persist the reply body. Resolves `true` once the reply is confirmed so the per-thread draft can be cleared; `false` keeps the draft for retry. */
  onSubmit: opaque<(contentText: string) => Promise<boolean>>(),
  currentUserDisplayName: Schema.optional(Schema.String),
  currentUserAvatarUrl: Schema.optional(Schema.String),
})

export const ReplyComposerEvents = UiSchema.TaggedEnum({
  // Soft close (Escape) or an explicit discard. The per-thread draft is kept on Escape and cleared on discard.
  RequestedDismiss: {},
})

const ReplyComposerMessage = UiSchema.TaggedEnum({
  TypedInEditor: { value: Schema.String },
  SubmittedEditor: { contentText: Schema.String },
  CancelledEditor: {},
  DiscardedEditor: {},
  ChangedStoredDraft: { value: Schema.String },
  CompletedSubmitReply: { persisted: Schema.Boolean },
})

const WriteReplyDraft = Command.make(
  'ui/WriteReplyDraft',
  { args: { key: Schema.String, value: Schema.String } },
  ({ key, value }) =>
    Effect.sync(() => {
      writeDraftField(key, value)
      return Component.noop
    }),
)

const ClearReplyDraft = Command.make('ui/ClearReplyDraft', { args: { key: Schema.String } }, ({ key }) =>
  Effect.sync(() => {
    clearDraftField(key)
    return Component.noop
  }),
)

// A rejected promise keeps the draft, as an answer of `false` does.
const SubmitReply = Command.make(
  'ui/SubmitReply',
  { args: { contentText: Schema.String, onSubmit: opaque<(contentText: string) => Promise<boolean>>() } },
  ({ contentText, onSubmit }) =>
    Effect.tryPromise(() => onSubmit(contentText)).pipe(
      Effect.match({
        onSuccess: (persisted) => ReplyComposerMessage.CompletedSubmitReply({ persisted }),
        onFailure: () => ReplyComposerMessage.CompletedSubmitReply({ persisted: false }),
      }),
    ),
)

// Root-comment-scoped reply composer: the `CommentEditor` core wrapped with the `comment:reply:{rootCommentId}` sessionStorage draft convention.
// Draw it as `ReplyComposer(h, { props: { rootCommentId, onSubmit, currentUserDisplayName?, currentUserAvatarUrl? }, onEmit: { RequestedDismiss: () => msg } })`, keyed by the root comment.
export const ReplyComposer = Html.component({
  name: 'ReplyComposer',
  props: ReplyComposerProps,
  model: Schema.Struct({ draft: Schema.String }),
  message: ReplyComposerMessage,
  events: ReplyComposerEvents,
  restore: false,
}).make({
  init: ({ props }) => ({ draft: readDraft(draftSessionStorageKeys.reply(props.rootCommentId)) }),
  update: {
    TypedInEditor: ($, { value }) =>
      $.evolve({ draft: value.trim() === '' ? '' : value }).run(
        WriteReplyDraft.make({ key: draftSessionStorageKeys.reply($.props.rootCommentId), value }),
      ),
    SubmittedEditor: ($, { contentText }) =>
      $.run(SubmitReply.make({ contentText, onSubmit: $.props.onSubmit })),
    // Escape soft-closes and keeps the draft.
    CancelledEditor: ($) => $.emit(ReplyComposerEvents.RequestedDismiss()),
    DiscardedEditor: ($) =>
      $.evolve({ draft: '' })
        .run(ClearReplyDraft.make({ key: draftSessionStorageKeys.reply($.props.rootCommentId) }))
        .emit(ReplyComposerEvents.RequestedDismiss()),
    ChangedStoredDraft: ($, { value }) => $.evolve({ draft: value }),
    CompletedSubmitReply: ($, { persisted }) =>
      persisted
        ? $.evolve({ draft: '' }).run(ClearReplyDraft.make({ key: draftSessionStorageKeys.reply($.props.rootCommentId) }))
        : $.model,
  },
  subscriptions: ({ props }) => [
    Subscription.make('stored-draft', [draftSessionStorageKeys.reply(props.rootCommentId)], ([key]) =>
      draftFieldStream(key).pipe(Stream.map((value) => ReplyComposerMessage.ChangedStoredDraft({ value }))),
    ),
  ],
  view: (h, model) =>
    h.div
      .class('artifact-viewer-v2-reply-composer')
      // React's `onMouseDown` stopped the press reaching the review rail's own handler.
      .on('mousedown', () => undefined)
      .children(
        CommentEditor(h, {
          props: {
            value: model.draft,
            placeholder: 'Reply...',
            autoFocus: true,
            showDiscard: true,
            currentUserDisplayName: h.props.currentUserDisplayName,
            currentUserAvatarUrl: h.props.currentUserAvatarUrl,
            variant: 'inline-reply',
          },
          onEmit: {
            Typed: ({ value }) => ReplyComposerMessage.TypedInEditor({ value }),
            Submitted: ({ contentText }) => ReplyComposerMessage.SubmittedEditor({ contentText }),
            Cancelled: () => ReplyComposerMessage.CancelledEditor(),
            Discarded: () => ReplyComposerMessage.DiscardedEditor(),
          },
        }),
      ),
})

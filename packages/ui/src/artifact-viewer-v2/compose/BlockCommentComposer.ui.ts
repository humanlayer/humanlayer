import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Check, Trash2, X } from 'lucide'

import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '../../components/avatar.ui'
import { Button } from '../../components/button.ui'
import { CommentEditor } from '../../components/comment-editor.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/tooltip.ui'
import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { clearDraftField, draftFieldStream, readDraft, writeDraftField } from '../../hooks/use-draft-field.ui'
import { getInitials } from '../../lib/comment-utils'
import { draftSessionStorageKeys } from '../../lib/draft-session-storage-keys'
import type { AnchorV2 } from '../anchor/types'
import { APPROVE_ACTION, DELETE_ACTION } from '../toolbar/review-actions'
import { serializeCommentText } from './comment-doc'

export interface BlockCommentSubmission {
  contentText: string
  /** TipTap doc JSON string produced by the V2 serializer. */
  contentJson: string
  /** The exact anchor this composer was opened for, forwarded untouched. */
  anchor: AnchorV2
}

type SubmitBlockComment = (submission: BlockCommentSubmission) => Promise<boolean>

export const BlockCommentComposerProps = Schema.Struct({
  /** Scopes the persisted draft: one in-progress comment per artifact. */
  artifactId: Schema.String,
  /** Whole-block anchor of the target block, captured when the composer opened. */
  anchor: opaque<AnchorV2>(),
  /** Viewport rectangle of the target block, for popover positioning. */
  blockRect: opaque<DOMRect>(),
  // It answers whether the comment was persisted, which only a callback can say; the draft is kept when it was not.
  onSubmit: opaque<SubmitBlockComment>(),
  currentUserDisplayName: Schema.optional(Schema.String),
  currentUserAvatarUrl: Schema.optional(Schema.String),
})

export const BlockCommentComposerEvents = UiSchema.TaggedEnum({
  // Soft close (Escape). The artifact-scoped draft and exact target are kept.
  RequestedCloseComposer: {},
  // Fully dismiss the target after an explicit Discard.
  RequestedDismissTarget: {},
  // An instant verdict against the composer's exact controller target.
  RequestedSubmitVerdict: { kind: Schema.Literals(['deletion', 'approval']) },
})

const BlockCommentComposerMessage = UiSchema.TaggedEnum({
  TypedInEditor: { value: Schema.String },
  SubmittedEditor: { contentText: Schema.String },
  CancelledEditor: {},
  ClickedVerdict: { kind: Schema.Literals(['deletion', 'approval']) },
  ClickedDiscard: {},
  ChangedStoredDraft: { value: Schema.String },
  CompletedSubmitBlockComment: { persisted: Schema.Boolean },
})

const WriteBlockCommentDraft = Command.make(
  'ui/WriteBlockCommentDraft',
  { args: { key: Schema.String, value: Schema.String } },
  ({ key, value }) =>
    Effect.sync(() => {
      writeDraftField(key, value)
      return Component.noop
    }),
)

const ClearBlockCommentDraft = Command.make('ui/ClearBlockCommentDraft', { args: { key: Schema.String } }, ({ key }) =>
  Effect.sync(() => {
    clearDraftField(key)
    return Component.noop
  }),
)

// A rejected promise keeps the draft, as an answer of `false` does.
const SubmitBlockComment = Command.make(
  'ui/SubmitBlockComment',
  { args: { submission: opaque<BlockCommentSubmission>(), onSubmit: opaque<SubmitBlockComment>() } },
  ({ submission, onSubmit }) =>
    Effect.tryPromise(() => onSubmit(submission)).pipe(
      Effect.match({
        onSuccess: (persisted) => BlockCommentComposerMessage.CompletedSubmitBlockComment({ persisted }),
        onFailure: () => BlockCommentComposerMessage.CompletedSubmitBlockComment({ persisted: false }),
      }),
    ),
)

// Focused-block comment composer: a floating card positioned against the target block's current rectangle, wrapping the `CommentEditor` core and the artifact-scoped sessionStorage draft.
// Draw it as `BlockCommentComposer(h, { props: {...}, onEmit: { RequestedCloseComposer, RequestedDismissTarget, RequestedSubmitVerdict: ({ kind }) => msg } })`.
export const BlockCommentComposer = Html.component({
  name: 'BlockCommentComposer',
  props: BlockCommentComposerProps,
  model: Schema.Struct({ draft: Schema.String }),
  message: BlockCommentComposerMessage,
  events: BlockCommentComposerEvents,
  restore: false,
}).make({
  init: ({ props }) => ({ draft: readDraft(draftSessionStorageKeys.newComment(props.artifactId)) }),
  update: {
    TypedInEditor: ($, { value }) =>
      $.evolve({ draft: value.trim() === '' ? '' : value }).run(
        WriteBlockCommentDraft.make({ key: draftSessionStorageKeys.newComment($.props.artifactId), value }),
      ),
    SubmittedEditor: ($, { contentText }) =>
      $.run(
        SubmitBlockComment.make({
          submission: { contentText, contentJson: serializeCommentText(contentText), anchor: $.props.anchor },
          onSubmit: $.props.onSubmit,
        }),
      ),
    CancelledEditor: ($) => $.emit(BlockCommentComposerEvents.RequestedCloseComposer()),
    ClickedVerdict: ($, { kind }) => $.emit(BlockCommentComposerEvents.RequestedSubmitVerdict({ kind })),
    ClickedDiscard: ($) =>
      $.evolve({ draft: '' })
        .run(ClearBlockCommentDraft.make({ key: draftSessionStorageKeys.newComment($.props.artifactId) }))
        .emit(BlockCommentComposerEvents.RequestedDismissTarget()),
    ChangedStoredDraft: ($, { value }) => $.evolve({ draft: value }),
    CompletedSubmitBlockComment: ($, { persisted }) =>
      persisted
        ? $.evolve({ draft: '' }).run(
            ClearBlockCommentDraft.make({ key: draftSessionStorageKeys.newComment($.props.artifactId) }),
          )
        : $.model,
  },
  subscriptions: ({ props }) => [
    Subscription.make('stored-draft', [draftSessionStorageKeys.newComment(props.artifactId)], ([key]) =>
      draftFieldStream(key).pipe(Stream.map((value) => BlockCommentComposerMessage.ChangedStoredDraft({ value }))),
    ),
  ],
  view: (h, model) => {
    const displayName = h.props.currentUserDisplayName || 'You'
    const hasInput = model.draft !== ''
    // Clamp like the V1 floating form: below the block, kept inside the viewport.
    const top = Math.max(8, Math.min(h.props.blockRect.bottom + 8, window.innerHeight - 240))
    const left = Math.max(8, Math.min(h.props.blockRect.left, window.innerWidth - 488))

    return h.div
      .class('artifact-viewer-v2-block-composer fixed z-50')
      .style({ top: `${top}px`, left: `${left}px` })
      // React stopped the press reaching the document's own handlers.
      .on('mousedown', () => undefined)
      .children(
        h.div.class('bg-popover border border-border rounded-md shadow-lg w-[30rem] outline outline-2 outline-accent').children(
          h.div.class('flex items-center gap-1 px-3 pt-2').children(
            Avatar(h, {
              key: 'avatar',
              props: { src: h.props.currentUserAvatarUrl },
              view: (avatar) =>
                AvatarRoot(h, avatar, { class: 'size-6 shrink-0' }).children(
                  AvatarImage(h, avatar, { alt: displayName }),
                  AvatarFallback(h, avatar, { class: 'text-[9px]' })?.children(getInitials(displayName)),
                ),
            }),
            hasInput
              ? h.span.class('truncate text-xs font-medium').children(displayName)
              : [
                  // These buttons intentionally omit hotkey hints because composer focus does not handle their shortcuts.
                  Button(h, { class: 'ml-auto', variant: 'ghost', size: 'sm' })
                    .key('approve')
                    .on('click', BlockCommentComposerMessage.ClickedVerdict({ kind: APPROVE_ACTION.kind }))
                    .children(Icon(h, 'Check', Check, { class: 'mr-1 h-3.5 w-3.5' }), APPROVE_ACTION.label),
                  Button(h, { variant: 'ghost', size: 'sm', class: 'text-destructive hover:text-destructive' })
                    .key('delete')
                    .on('click', BlockCommentComposerMessage.ClickedVerdict({ kind: DELETE_ACTION.kind }))
                    .children(Icon(h, 'Trash2', Trash2, { class: 'mr-1 h-3.5 w-3.5' }), DELETE_ACTION.label),
                ],
            Tooltip(h, {
              key: 'discard',
              props: { side: 'bottom' },
              view: (tooltip) =>
                TooltipTrigger(
                  tooltip,
                  Button(h, { variant: 'ghost', size: 'icon', class: 'ml-auto h-5 w-5 shrink-0' })
                    .attr('aria-label', 'Discard')
                    .on('click', BlockCommentComposerMessage.ClickedDiscard()),
                ).children(
                  Icon(h, 'X', X, { class: 'h-3 w-3' }),
                  TooltipContent(h, tooltip, { children: ['Discard'] }),
                ),
            }),
          ),
          CommentEditor(h, {
            props: {
              value: model.draft,
              placeholder: 'Add comment...',
              autoFocus: true,
              variant: 'block-comment',
            },
            onEmit: {
              Typed: ({ value }) => BlockCommentComposerMessage.TypedInEditor({ value }),
              Submitted: ({ contentText }) => BlockCommentComposerMessage.SubmittedEditor({ contentText }),
              Cancelled: () => BlockCommentComposerMessage.CancelledEditor(),
              // No discard button is drawn in this variant.
              Discarded: () => undefined,
            },
          }),
        ),
      )
  },
})

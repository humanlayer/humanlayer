import { Command, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Effect, Schema, Stream } from 'effect'
import { UnfoldVertical } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'
import { draftFieldStream, readDraft } from '../hooks/use-draft-field.ui'
import { formatThreadForLlm, type GetMarkdownContextForComment, getInitials } from '../lib/comment-utils'
import { draftSessionStorageKeys } from '../lib/draft-session-storage-keys'
import { cn } from '../lib/utils'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from './avatar.ui'
import { Button } from './button.ui'
import { ClearCommentEditDraft, CommentCard, CopyCommentText, WriteCommentEditDraft } from './comment-card.ui'
import { CommentEditor } from './comment-editor.ui'
export interface UserInfo {
  displayName?: string
  avatarUrl?: string
}

const COLLAPSED_REPLIES_PER_END = 3

type ReplyCallback = (parentCommentId: string, contentText: string, contentJson: string) => boolean | void

export const CommentThreadProps = Schema.Struct({
  /** Artifact filename for XML wrapper tag */
  artifactFilename: Schema.optional(Schema.String),
  rootComment: opaque<ArtifactComment>(),
  replies: opaque<ArtifactComment[]>(),
  // `false` means the parent refused the reply, which keeps the draft: only a callback can say it.
  onReply: opaque<ReplyCallback>(),
  // `onEdit`, `onResolve`, `onUnresolve`, `onCollapse` and `onAppendToAgentInput` were given.
  canEdit: Schema.optional(Schema.Boolean),
  canResolve: Schema.optional(Schema.Boolean),
  canUnresolve: Schema.optional(Schema.Boolean),
  canCollapse: Schema.optional(Schema.Boolean),
  canAppendToAgentInput: Schema.optional(Schema.Boolean),
  currentUserId: Schema.String,
  userLookup: Schema.optional(opaque<Map<string, UserInfo>>()),
  /** Lazily resolve markdown block context for a comment */
  getMarkdownContextForComment: Schema.optional(opaque<GetMarkdownContextForComment>()),
  /** Whether the root comment's anchor block could not be found in the current document */
  isOutdated: Schema.optional(Schema.Boolean),
})

type CommentThreadPropsType = Schema.Schema.Type<typeof CommentThreadProps>

export const CommentThreadEvents = UiSchema.TaggedEnum({
  Deleted: { commentId: Schema.String },
  Edited: { commentId: Schema.String, contentText: Schema.String, contentJson: Schema.String },
  Resolved: { commentId: Schema.String },
  Unresolved: { commentId: Schema.String },
  Collapsed: {},
  // The thread, or a comment, formatted for the agent, to append to the agent input.
  RequestedAppendToAgentInput: { text: Schema.String },
})

const CommentThreadMessage = UiSchema.TaggedEnum({
  ClickedExpandResolved: {},
  ClickedShowAllReplies: {},
  ChangedReplyDraft: { value: Schema.String },
  TypedReply: { value: Schema.String },
  SubmittedReply: { contentText: Schema.String, contentJson: Schema.String },
  CompletedSubmitReply: { accepted: Schema.Boolean },
  ClickedCardHighlight: {},
  CollapsedCard: {},
  DeletedCard: { commentId: Schema.String },
  EditedCard: { commentId: Schema.String, contentText: Schema.String, contentJson: Schema.String },
  ResolvedCard: { commentId: Schema.String },
  UnresolvedCard: { commentId: Schema.String },
  AppendedCard: { text: Schema.String },
  RequestedCopyThreadForLlm: {},
  RequestedSendThreadToAgent: {},
  RequestedSendThreadToAgentAndResolve: {},
})

const replyKey = (rootId: string) => draftSessionStorageKeys.reply(rootId)

const authorId = (comment: ArtifactComment) => comment.created_by_user_id ?? comment.anonymous_author_id ?? comment.id

const formatThread = (props: CommentThreadPropsType) => {
  const { rootComment, replies, userLookup } = props
  return formatThreadForLlm({
    artifactFilename: props.artifactFilename,
    markdownContext: props.getMarkdownContextForComment?.(rootComment.id),
    rootComment: {
      id: rootComment.id,
      contentText: rootComment.content_text,
      isResolved: rootComment.is_resolved,
      createdByUserId: authorId(rootComment),
    },
    replies: replies.map((r) => ({
      id: r.id,
      contentText: r.content_text,
      isResolved: r.is_resolved,
      createdByUserId: authorId(r),
    })),
    userLookup,
  })
}

// `onReply` answers whether the parent took the reply, so it runs in a Command and its answer is the message.
const SubmitReply = Command.make(
  'ui/SubmitCommentThreadReply',
  {
    args: {
      onReply: opaque<ReplyCallback>(),
      parentCommentId: Schema.String,
      contentText: Schema.String,
      contentJson: Schema.String,
    },
  },
  ({ onReply, parentCommentId, contentText, contentJson }) =>
    Effect.sync(() =>
      CommentThreadMessage.CompletedSubmitReply({ accepted: onReply(parentCommentId, contentText, contentJson) !== false }),
    ),
)

// React's `focusReplyEditor`: a click on the highlighted quote focuses the reply textarea. A parent cannot call a node, so a counter the mount watches asks for it; the first value is the baseline.
const FocusReplyEditor = Mount.makeStream(
  'FocusCommentThreadReplyEditor',
  { args: { nonce: Schema.Number } },
  (node: HTMLElement, _args, changes) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* () {
        let seen: number | undefined
        yield* Stream.runForEach(changes, (args) =>
          Effect.sync(() => {
            if (seen !== undefined && args.nonce !== seen) {
              node.querySelector<HTMLTextAreaElement>('textarea')?.focus()
            }
            seen = args.nonce
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

// Draw it as `CommentThread(h, { key?, props: { rootComment, replies, onReply, currentUserId, ... }, onEmit })`.
// Each `onX` callback the React thread took is a `canX` prop (so its control shows) and an event; `onDelete` is always on, as every caller gave it.
// `onReply` stays a prop: its answer (`false` refuses) decides whether the reply draft is cleared.
export const CommentThread = Html.component({
  name: 'CommentThread',
  props: CommentThreadProps,
  model: Schema.Struct({
    showAllReplies: Schema.Boolean,
    // React reset this to `is_resolved` whenever the root's id or `is_resolved` changed: the Model holds what it was set against, and a mismatch means "reset".
    resolvedCollapsed: Schema.Boolean,
    syncedId: Schema.String,
    syncedResolved: Schema.Boolean,
    replyDraft: Schema.String,
    focusNonce: Schema.Number,
  }),
  message: CommentThreadMessage,
  events: CommentThreadEvents,
}).make({
  init: ($) =>
    $.set({
      showAllReplies: false,
      resolvedCollapsed: $.props.rootComment.is_resolved,
      syncedId: $.props.rootComment.id,
      syncedResolved: $.props.rootComment.is_resolved,
      replyDraft: readDraft(replyKey($.props.rootComment.id)),
      focusNonce: 0,
    }),
  update: {
    ClickedExpandResolved: ($) =>
      $.evolve({
        resolvedCollapsed: false,
        syncedId: $.props.rootComment.id,
        syncedResolved: $.props.rootComment.is_resolved,
      }),
    ClickedShowAllReplies: ($) => $.evolve({ showAllReplies: true }),
    ChangedReplyDraft: ($, { value }) => $.evolve({ replyDraft: value }),
    TypedReply: ($, { value }) =>
      $.evolve({ replyDraft: value.trim() === '' ? '' : value }).run(
        WriteCommentEditDraft.make({ key: replyKey($.props.rootComment.id), value }),
      ),
    SubmittedReply: ($, { contentText, contentJson }) =>
      $.run(
        SubmitReply.make({
          onReply: $.props.onReply,
          parentCommentId: $.props.rootComment.id,
          contentText,
          contentJson,
        }),
      ),
    CompletedSubmitReply: ($, { accepted }) =>
      accepted
        ? $.evolve({ replyDraft: '' }).run(ClearCommentEditDraft.make({ key: replyKey($.props.rootComment.id) }))
        : $.model,
    ClickedCardHighlight: ($) => $.evolve({ focusNonce: (nonce) => nonce + 1 }),
    CollapsedCard: ($) => {
      const { rootComment, canCollapse } = $.props
      if (!rootComment.is_resolved) {
        return canCollapse === true ? $.emit(CommentThreadEvents.Collapsed()) : $.model
      }
      const collapsed = $.evolve({ resolvedCollapsed: true, syncedId: rootComment.id, syncedResolved: true })
      return canCollapse === true ? collapsed.emit(CommentThreadEvents.Collapsed()) : collapsed
    },
    DeletedCard: ($, { commentId }) => $.emit(CommentThreadEvents.Deleted({ commentId })),
    EditedCard: ($, { commentId, contentText, contentJson }) =>
      $.props.canEdit === true
        ? $.emit(CommentThreadEvents.Edited({ commentId, contentText, contentJson }))
        : $.model,
    ResolvedCard: ($, { commentId }) => $.emit(CommentThreadEvents.Resolved({ commentId })),
    UnresolvedCard: ($, { commentId }) => $.emit(CommentThreadEvents.Unresolved({ commentId })),
    AppendedCard: ($, { text }) => $.emit(CommentThreadEvents.RequestedAppendToAgentInput({ text })),
    RequestedCopyThreadForLlm: ($) => $.run(CopyCommentText.make({ text: formatThread($.props) })),
    RequestedSendThreadToAgent: ($) =>
      $.props.canAppendToAgentInput === true
        ? $.emit(CommentThreadEvents.RequestedAppendToAgentInput({ text: formatThread($.props) }))
        : $.model,
    RequestedSendThreadToAgentAndResolve: ($) => {
      if ($.props.canAppendToAgentInput !== true) {
        return $.model
      }
      const append = CommentThreadEvents.RequestedAppendToAgentInput({ text: formatThread($.props) })
      return $.props.canResolve === true
        ? $.emit(append, CommentThreadEvents.Resolved({ commentId: $.props.rootComment.id }))
        : $.emit(append)
    },
  },
  subscriptions: ($) => [
    Subscription.make('reply-draft', [replyKey($.props.rootComment.id)], ([key]) =>
      draftFieldStream(key).pipe(Stream.map((value) => CommentThreadMessage.ChangedReplyDraft({ value }))),
    ),
  ],
  view: (h, model) => {
    const { rootComment, replies, userLookup, currentUserId } = h.props
    const artifactFilename = h.props.artifactFilename
    const canAppend = h.props.canAppendToAgentInput === true
    const hasReplies = replies.length > 0

    const currentUser = userLookup?.get(currentUserId)
    const author = userLookup?.get(authorId(rootComment))
    const authorName = author?.displayName ?? rootComment.anonymous_guest_name ?? authorId(rootComment)

    const collapsedResolved =
      model.syncedId === rootComment.id && model.syncedResolved === rootComment.is_resolved
        ? model.resolvedCollapsed
        : rootComment.is_resolved

    if (rootComment.is_resolved && collapsedResolved) {
      return h.div
        .class('rounded-md border overflow-hidden relative transition-colors duration-200 bg-card')
        .children(
          h.button
            .attr('type', 'button')
            .class(
              'flex w-full items-center gap-2 p-3 pr-10 text-left text-sm text-muted-foreground hover:bg-muted/50 transition-colors',
            )
            .on('click', CommentThreadMessage.ClickedExpandResolved())
            .children(
              Avatar(h, {
                key: 'resolved-avatar',
                props: { src: author?.avatarUrl ?? '' },
                view: (avatar) =>
                  AvatarRoot(h, avatar, { class: 'size-5 shrink-0 border border-border' }).children(
                    AvatarImage(h, avatar, { alt: author?.displayName ?? '', class: 'absolute inset-0 object-cover' }),
                    AvatarFallback(h, avatar, { class: 'text-[8px]' })?.children(getInitials(authorName)),
                  ),
              }),
              h.span.class('flex-1 truncate').children('This comment has been resolved.'),
            ),
          h.div
            .class('absolute top-2.5 right-2')
            .children(
              Button(h, { variant: 'secondary', size: 'icon', class: 'h-6 w-6' })
                .on('click', CommentThreadMessage.ClickedExpandResolved())
                .attr('aria-label', 'Expand resolved comment')
                .children(Icon(h, 'UnfoldVertical', UnfoldVertical, { class: 'h-3.5 w-3.5' })),
            ),
        )
    }

    const shouldCollapse = replies.length > COLLAPSED_REPLIES_PER_END * 2
    const hiddenCount = replies.length - COLLAPSED_REPLIES_PER_END * 2
    const collapsed = shouldCollapse && !model.showAllReplies

    const replyCard = (reply: ArtifactComment) =>
      CommentCard(h, {
        key: reply.id,
        props: {
          artifactFilename,
          comment: reply,
          canDelete: true,
          canEdit: h.props.canEdit,
          currentUserId,
          authorDisplayName: userLookup?.get(authorId(reply))?.displayName ?? reply.anonymous_guest_name ?? undefined,
          authorAvatarUrl: userLookup?.get(authorId(reply))?.avatarUrl,
          isReply: true,
        },
        onEmit: {
          Deleted: ({ commentId }) => CommentThreadMessage.DeletedCard({ commentId }),
          Edited: ({ commentId, contentText, contentJson }) =>
            CommentThreadMessage.EditedCard({ commentId, contentText, contentJson }),
          Resolved: () => undefined,
          Unresolved: () => undefined,
          Collapsed: () => undefined,
          ClickedHighlight: () => undefined,
          RequestedCopyThreadForLlm: () => undefined,
          RequestedAppendToAgentInput: () => undefined,
          RequestedSendThreadToAgent: () => undefined,
          RequestedSendThreadToAgentAndResolve: () => undefined,
        },
      })

    const rootCard = CommentCard(h, {
      key: 'root',
      props: {
        artifactFilename,
        comment: rootComment,
        canDelete: true,
        canEdit: h.props.canEdit,
        canResolve: h.props.canResolve,
        canUnresolve: h.props.canUnresolve,
        canCollapse: rootComment.is_resolved || h.props.canCollapse === true,
        currentUserId,
        authorDisplayName: author?.displayName ?? rootComment.anonymous_guest_name ?? undefined,
        authorAvatarUrl: author?.avatarUrl,
        hideHighlightedText: true,
        canCopyThreadForLlm: hasReplies,
        canAppendToAgentInput: canAppend,
        canSendThreadToAgent: canAppend && hasReplies,
        canSendThreadToAgentAndResolve: canAppend && hasReplies,
        getMarkdownContextForComment: h.props.getMarkdownContextForComment,
        isOutdated: h.props.isOutdated,
      },
      onEmit: {
        Deleted: ({ commentId }) => CommentThreadMessage.DeletedCard({ commentId }),
        Edited: ({ commentId, contentText, contentJson }) =>
          CommentThreadMessage.EditedCard({ commentId, contentText, contentJson }),
        Resolved: ({ commentId }) => CommentThreadMessage.ResolvedCard({ commentId }),
        Unresolved: ({ commentId }) => CommentThreadMessage.UnresolvedCard({ commentId }),
        Collapsed: () => CommentThreadMessage.CollapsedCard(),
        ClickedHighlight: () => CommentThreadMessage.ClickedCardHighlight(),
        RequestedCopyThreadForLlm: () => CommentThreadMessage.RequestedCopyThreadForLlm(),
        RequestedAppendToAgentInput: ({ text }) => CommentThreadMessage.AppendedCard({ text }),
        RequestedSendThreadToAgent: () => CommentThreadMessage.RequestedSendThreadToAgent(),
        RequestedSendThreadToAgentAndResolve: () => CommentThreadMessage.RequestedSendThreadToAgentAndResolve(),
      },
    })

    const replyCards = collapsed
      ? [
          ...replies.slice(0, COLLAPSED_REPLIES_PER_END).map(replyCard),
          h.button
            .attr('type', 'button')
            .class(
              'w-full px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted/50 transition-colors text-center cursor-pointer',
            )
            .on('click', CommentThreadMessage.ClickedShowAllReplies())
            .children(`${hiddenCount} more ${hiddenCount === 1 ? 'reply' : 'replies'}`),
          ...replies.slice(-COLLAPSED_REPLIES_PER_END).map(replyCard),
        ]
      : replies.map(replyCard)

    return h.div
      .class(cn('rounded-md border overflow-hidden bg-card', rootComment.is_resolved && 'opacity-60'))
      .children(
        h.div.class('divide-y divide-border').children(rootCard, replyCards),
        h.div
          .class('border-t border-border')
          .onMount(FocusReplyEditor({ nonce: model.focusNonce }))
          .children(
            CommentEditor(h, {
              props: {
                value: model.replyDraft,
                placeholder: 'Reply...',
                currentUserDisplayName: currentUser?.displayName,
              },
              onEmit: {
                Typed: ({ value }) => CommentThreadMessage.TypedReply({ value }),
                Submitted: ({ contentText, contentJson }) =>
                  CommentThreadMessage.SubmittedReply({ contentText, contentJson }),
                Cancelled: () => undefined,
                Discarded: () => undefined,
              },
            }),
          ),
      )
  },
})

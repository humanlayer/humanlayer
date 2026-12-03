import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Effect, Schema, Stream } from 'effect'

import { opaque } from '../effect-ui/opaque'
import { CommentEditor } from './comment-editor.ui'
import type { UserInfo } from './comment-thread.ui'
import { CommentThread } from './comment-thread.ui'
import { ResolvedCommentSection } from './resolved-comment-section.ui'

type ReplyCallback = (parentCommentId: string, contentText: string, contentJson: string) => boolean | void

type CommentThreadData = { readonly root: ArtifactComment; readonly replies: ArtifactComment[] }

// The React section took one callback per action. `canEdit`, `canResolve` and `canUnresolve` say whether `onEdit`, `onResolve` and `onUnresolve` were given; each callback is an event.
// `onReply` stays a callback prop, as it does on `CommentThread`: its answer decides whether the reply draft is cleared.
export const GeneralCommentSectionProps = Schema.Struct({
  threads: opaque<CommentThreadData[]>(),
  onReply: opaque<ReplyCallback>(),
  canEdit: Schema.optional(Schema.Boolean),
  canResolve: Schema.optional(Schema.Boolean),
  canUnresolve: Schema.optional(Schema.Boolean),
  currentUserId: Schema.String,
  userLookup: Schema.optional(opaque<Map<string, UserInfo>>()),
  currentUserDisplayName: Schema.optional(Schema.String),
})

export const GeneralCommentSectionEvents = UiSchema.TaggedEnum({
  Deleted: { commentId: Schema.String },
  Edited: { commentId: Schema.String, contentText: Schema.String, contentJson: Schema.String },
  Resolved: { commentId: Schema.String },
  Unresolved: { commentId: Schema.String },
  Created: { contentText: Schema.String, contentJson: Schema.String },
})

const GeneralCommentSectionMessage = UiSchema.TaggedEnum({
  DeletedThreadComment: { commentId: Schema.String },
  EditedThreadComment: { commentId: Schema.String, contentText: Schema.String, contentJson: Schema.String },
  ResolvedThreadComment: { commentId: Schema.String },
  UnresolvedThreadComment: { commentId: Schema.String },
  TypedNewComment: { value: Schema.String },
  SubmittedNewComment: { contentText: Schema.String, contentJson: Schema.String },
})

type Message = Schema.Schema.Type<typeof GeneralCommentSectionMessage>

// React's effect: a new thread scrolls to it and focuses its reply editor, a new reply scrolls to the bottom editor. The first args are the baseline (the previous counts start at 0, so nothing happens on mount).
// The node's children are the heading, the active threads (when there are any), the resolved section (when there are any) and the editor, so the last thread and the editor are found from the node.
const ScrollToNewComment = Mount.makeStream(
  'ScrollGeneralCommentSection',
  { args: { totalActiveComments: Schema.Number, activeThreadCount: Schema.Number } },
  (node: HTMLDivElement, _args, changes) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* () {
        let prevCommentCount = 0
        let prevThreadCount = 0
        yield* Stream.runForEach(changes, (args) =>
          Effect.sync(() => {
            const isNewThread = args.activeThreadCount > prevThreadCount && prevThreadCount > 0
            const isNewComment = args.totalActiveComments > prevCommentCount && prevCommentCount > 0

            if (isNewThread) {
              // New thread created: scroll to it and focus its reply editor
              const threadEl = node.children[1]?.lastElementChild
              if (threadEl) {
                threadEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                // Focus the reply editor's contenteditable element within the new thread
                requestAnimationFrame(() => {
                  threadEl.querySelector<HTMLElement>('[contenteditable="true"]')?.focus()
                })
              }
            } else if (isNewComment) {
              // Reply added to existing thread: scroll to bottom editor
              node.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
            }

            prevCommentCount = args.totalActiveComments
            prevThreadCount = args.activeThreadCount
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

// Draw it as `GeneralCommentSection(h, { props, onEmit })`. The text of the new comment is local state, as it was in React.
export const GeneralCommentSection = Html.component({
  name: 'UiGeneralCommentSection',
  props: GeneralCommentSectionProps,
  model: Schema.Struct({ newCommentValue: Schema.String }),
  message: GeneralCommentSectionMessage,
  events: GeneralCommentSectionEvents,
}).make({
  init: () => ({ newCommentValue: '' }),
  update: {
    DeletedThreadComment: ($, { commentId }) => $.emit(GeneralCommentSectionEvents.Deleted({ commentId })),
    EditedThreadComment: ($, { commentId, contentText, contentJson }) =>
      $.props.canEdit === true
        ? $.emit(GeneralCommentSectionEvents.Edited({ commentId, contentText, contentJson }))
        : $.model,
    ResolvedThreadComment: ($, { commentId }) =>
      $.props.canResolve === true ? $.emit(GeneralCommentSectionEvents.Resolved({ commentId })) : $.model,
    UnresolvedThreadComment: ($, { commentId }) =>
      $.props.canUnresolve === true ? $.emit(GeneralCommentSectionEvents.Unresolved({ commentId })) : $.model,
    TypedNewComment: ($, { value }) => $.evolve({ newCommentValue: value }),
    SubmittedNewComment: ($, { contentText, contentJson }) =>
      $.evolve({ newCommentValue: '' }).emit(GeneralCommentSectionEvents.Created({ contentText, contentJson })),
  },
  view: (h, model) => {
    const { threads, userLookup, currentUserId } = h.props
    const currentUser = userLookup?.get(currentUserId)
    const displayName = h.props.currentUserDisplayName ?? currentUser?.displayName

    const activeThreads: CommentThreadData[] = []
    const resolvedThreads: CommentThreadData[] = []
    for (const thread of threads) {
      if (thread.root.is_resolved) {
        resolvedThreads.push(thread)
      } else {
        activeThreads.push(thread)
      }
    }

    // Total comments in active threads (roots + replies)
    const totalActiveComments = activeThreads.reduce((sum, t) => sum + 1 + t.replies.length, 0)

    const resolvedSection = ResolvedCommentSection(h, {
      threads: resolvedThreads,
      onReply: h.props.onReply,
      onDelete: (commentId): Message => GeneralCommentSectionMessage.DeletedThreadComment({ commentId }),
      onEdit: h.props.canEdit
        ? (commentId, contentText, contentJson): Message =>
            GeneralCommentSectionMessage.EditedThreadComment({ commentId, contentText, contentJson })
        : undefined,
      onUnresolve: h.props.canUnresolve
        ? (commentId): Message => GeneralCommentSectionMessage.UnresolvedThreadComment({ commentId })
        : undefined,
      currentUserId,
      userLookup,
    })

    return h.div
      .class('space-y-3')
      .onMount(ScrollToNewComment({ totalActiveComments, activeThreadCount: activeThreads.length }))
      .children(
        h.div
          .class('text-xs font-medium text-muted-foreground uppercase tracking-wider')
          .children('General Comments'),
        activeThreads.length > 0
          ? h.div.class('space-y-3').children(
              activeThreads.map(({ root, replies }) =>
                h.div.key(root.id).children(
                  CommentThread(h, {
                    key: root.id,
                    props: {
                      rootComment: root,
                      replies,
                      onReply: h.props.onReply,
                      canEdit: h.props.canEdit,
                      canResolve: h.props.canResolve,
                      currentUserId,
                      userLookup,
                    },
                    onEmit: {
                      Deleted: ({ commentId }) => GeneralCommentSectionMessage.DeletedThreadComment({ commentId }),
                      Edited: ({ commentId, contentText, contentJson }) =>
                        GeneralCommentSectionMessage.EditedThreadComment({ commentId, contentText, contentJson }),
                      Resolved: ({ commentId }) => GeneralCommentSectionMessage.ResolvedThreadComment({ commentId }),
                      Unresolved: () => undefined,
                      Collapsed: () => undefined,
                      RequestedAppendToAgentInput: () => undefined,
                    },
                  }),
                ),
              ),
            )
          : null,
        resolvedSection === null ? null : h.div.children(resolvedSection),
        h.div.class('rounded-md border overflow-hidden').children(
          CommentEditor(h, {
            props: {
              value: model.newCommentValue,
              placeholder: 'Leave a comment...',
              currentUserDisplayName: displayName,
            },
            onEmit: {
              Typed: ({ value }) => GeneralCommentSectionMessage.TypedNewComment({ value }),
              Submitted: ({ contentText, contentJson }) =>
                GeneralCommentSectionMessage.SubmittedNewComment({ contentText, contentJson }),
              Cancelled: () => undefined,
              Discarded: () => undefined,
            },
          }),
        ),
      )
  },
})

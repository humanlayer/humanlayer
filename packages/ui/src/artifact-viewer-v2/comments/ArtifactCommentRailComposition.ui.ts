import type { Renderer, View } from '@effect/ui'
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Stream } from 'effect'

import type { CommentKind } from '../anchor/types'
import { ReplyComposer } from '../compose/ReplyComposer.ui'
import { ArtifactCommentReply } from './ArtifactCommentReply.ui'
import { type ArtifactCommentEditInput } from './ArtifactCommentThread'
import { ArtifactCommentThread } from './ArtifactCommentThread.ui'
import { ArtifactReviewRail } from './ArtifactReviewRail.ui'
import { type CommentVisibility, commentVisibilityEmptyLabel, visibleThreads } from './comment-visibility'
import { CommentVisibilityToggle } from './CommentVisibilityToggle.ui'
import { originalAnchorText } from './original-text'
import type { ProjectedCommentThread } from './project-comments'
import { isThreadResolved } from './resolution'
import { type DismissingThread, mergeDismissingThreads } from './thread-dismissal'
import { UnverifiedIdentityBadge } from './UnverifiedIdentityBadge.ui'

function toCommentKind(kind: string): CommentKind {
  return kind === 'deletion' || kind === 'approval' ? kind : 'comment'
}

export interface ArtifactCommentDeleteRequest {
  commentId: string
  memberIds: string[]
  target: 'reply' | 'root'
  replyCount: number
}

// The element a comment's delete menu trigger is drawn as: `onRequestDelete` receives `DeleteTrigger.at(commentId)`, which the caller focuses with `HtmlCommand.focus` when the delete dialog closes (React's `returnFocusElement`).
export const ArtifactCommentDeleteTrigger = Html.ref('ArtifactCommentRail.deleteTrigger', 'button')

type DeleteTriggerRef = Renderer.Ref<HTMLButtonElement>

// What a rail needs to draw one thread. Every callback is a message to send (React's callbacks returned nothing); the ones that answer a question (`submitReply`, `editComment`, `canDeleteComment`, `isThreadActive`) stay callbacks.
interface ThreadCallbacks<Msg> {
  readonly submitReply?: ((rootCommentId: string, contentText: string) => Promise<boolean>) | undefined
  /** Public viewers may reply directly; authenticated viewers reopen first. */
  readonly canReplyToResolved?: boolean | undefined
  readonly currentUserDisplayName?: string | undefined
  readonly currentUserAvatarUrl?: string | undefined
  readonly currentUserId?: string | undefined
  readonly editComment?: ((input: ArtifactCommentEditInput) => unknown) | undefined
  readonly canDeleteComment?:
    | ((input: { createdByUserId: string | null; createdByAgent: boolean; createdViaPublicShare: boolean }) => boolean)
    | undefined
  readonly onRequestDelete?:
    | ((request: ArtifactCommentDeleteRequest, triggerRef: DeleteTriggerRef) => NoInfer<Msg> | undefined)
    | undefined
  readonly onInspectGuestIdentity?: ((commentId: string) => NoInfer<Msg> | undefined) | undefined
  readonly isThreadActive?: ((rootId: string) => boolean) | undefined
  readonly activateThread?:
    | ((rootId: string, options: { reveal: 'rail' | 'document' }) => NoInfer<Msg> | undefined)
    | undefined
  readonly hoverThread?: ((rootId: string | null) => NoInfer<Msg> | undefined) | undefined
  readonly resolveThread?: ((rootCommentId: string) => NoInfer<Msg> | undefined) | undefined
  readonly reopenThread?: ((rootCommentId: string) => NoInfer<Msg> | undefined) | undefined
  readonly copyThreadLink?: ((rootId: string) => NoInfer<Msg> | undefined) | undefined
  readonly openReplyComposer?: ((rootId: string) => NoInfer<Msg> | undefined) | undefined
  readonly closeReplyComposer?: (() => NoInfer<Msg> | undefined) | undefined
}

// The delivery control the caller draws for a thread (React's `renderDeliveryControl`), as a child.
type DeliveryControl<Msg> = (thread: ProjectedCommentThread) => View.Content<Msg> | undefined

const ThreadContent = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly thread: ProjectedCommentThread
    readonly resolved: boolean
    readonly composerOpen: boolean
    readonly callbacks: ThreadCallbacks<Msg>
    readonly renderDeliveryControl?: DeliveryControl<Msg> | undefined
  },
) => {
  const { thread, resolved, composerOpen, callbacks } = input
  const rootId = thread.root.id
  const rootDeleteAllowed = callbacks.canDeleteComment?.({
    createdByUserId: thread.root.created_by_user_id,
    createdByAgent: thread.root.created_by_agent,
    createdViaPublicShare: thread.root.created_via_public_share ?? false,
  })
  const canReply = Boolean(callbacks.submitReply && (!resolved || callbacks.canReplyToResolved))
  const outdated = thread.placement.status === 'outdated'
  const approximate = !resolved && outdated && thread.approximate != null
  const deliveryControl = !resolved ? input.renderDeliveryControl?.(thread) : undefined
  const submitReply = callbacks.submitReply

  const requestDelete = (request: ArtifactCommentDeleteRequest) => () =>
    callbacks.onRequestDelete?.(request, ArtifactCommentDeleteTrigger.at(request.commentId))

  const replies =
    thread.replies.length > 0
      ? h.div.class('artifact-viewer-v2-comment-thread-replies').children(
          thread.replies.map((reply) => {
            const replyDeleteAllowed = callbacks.canDeleteComment?.({
              createdByUserId: reply.createdByUserId,
              createdByAgent: reply.createdByAgent,
              createdViaPublicShare: reply.createdViaPublicShare ?? false,
            })
            const deletable = Boolean(replyDeleteAllowed && callbacks.onRequestDelete)
            return h.div.key(reply.id).attr('data-comment-reply-id', reply.id).children(
              ArtifactCommentReply(h, {
                key: reply.id,
                props: {
                  authorName: reply.authorName,
                  authorAvatarUrl: reply.authorAvatarUrl,
                  createdAt: reply.createdAt,
                  contentText: reply.contentText,
                  createdByAgent: reply.createdByAgent,
                  isUnverified: reply.isUnverified,
                  inspectable: Boolean(reply.isUnverified && callbacks.onInspectGuestIdentity),
                  commentId: reply.id,
                  contentJson: reply.contentJson,
                  onEditComment:
                    reply.createdByUserId === callbacks.currentUserId && !reply.createdByAgent
                      ? callbacks.editComment
                      : undefined,
                  deletable,
                  deleteTriggerRef: deletable ? ArtifactCommentDeleteTrigger.at(reply.id) : undefined,
                  active: false,
                },
                onEmit: {
                  Activated: () => callbacks.activateThread?.(rootId, { reveal: 'document' }),
                  ChangedHover: ({ hovering }) => callbacks.hoverThread?.(hovering ? rootId : null),
                  RequestedInspectIdentity: () => callbacks.onInspectGuestIdentity?.(reply.id),
                  RequestedDelete: requestDelete({
                    commentId: reply.id,
                    memberIds: [reply.id],
                    target: 'reply',
                    replyCount: 0,
                  }),
                },
              }),
            )
          }),
        )
      : null

  const composer =
    composerOpen && submitReply && (!resolved || callbacks.canReplyToResolved)
      ? ReplyComposer(h, {
          key: rootId,
          props: {
            rootCommentId: rootId,
            onSubmit: (contentText) => submitReply(rootId, contentText),
            currentUserDisplayName: callbacks.currentUserDisplayName,
            currentUserAvatarUrl: callbacks.currentUserAvatarUrl,
          },
          onEmit: { RequestedDismiss: () => callbacks.closeReplyComposer?.() },
        })
      : null

  const deletable = Boolean(rootDeleteAllowed && callbacks.onRequestDelete)

  return ArtifactCommentThread(h, {
    key: rootId,
    props: {
      authorName: thread.authorName,
      authorAvatarUrl: thread.authorAvatarUrl,
      createdAt: thread.root.created_at,
      contentText: thread.root.content_text,
      commentId: rootId,
      contentJson: thread.root.content_json,
      onEditComment:
        thread.root.created_by_user_id === callbacks.currentUserId && !thread.root.created_by_agent
          ? callbacks.editComment
          : undefined,
      deletable,
      deleteTriggerRef: deletable ? ArtifactCommentDeleteTrigger.at(rootId) : undefined,
      kind: toCommentKind(thread.root.kind),
      active: !resolved && Boolean(callbacks.isThreadActive?.(rootId)),
      outdated,
      originalText: outdated ? originalAnchorText(thread.root.anchor_json) : null,
      resolved,
      jumpable: !resolved && (!outdated || approximate) && callbacks.activateThread !== undefined,
      jumpApproximate: approximate,
      replyable: canReply && !composerOpen,
      resolvable: !resolved && callbacks.resolveThread !== undefined,
      reopenable: resolved && callbacks.reopenThread !== undefined,
      copyLinkable: callbacks.copyThreadLink !== undefined,
      hasDeliveryControl: Boolean(deliveryControl),
    },
    onEmit: {
      Activated: () => callbacks.activateThread?.(rootId, { reveal: resolved ? 'rail' : 'document' }),
      ChangedHover: ({ hovering }) => (resolved ? undefined : callbacks.hoverThread?.(hovering ? rootId : null)),
      RequestedJumpTo: () => callbacks.activateThread?.(rootId, { reveal: 'document' }),
      RequestedReply: () => callbacks.openReplyComposer?.(rootId),
      RequestedResolve: () => callbacks.resolveThread?.(rootId),
      RequestedReopen: () => callbacks.reopenThread?.(rootId),
      RequestedDelete: requestDelete({
        commentId: rootId,
        memberIds: [rootId, ...thread.replies.map((reply) => reply.id)],
        target: 'root',
        replyCount: thread.replies.length,
      }),
      RequestedCopyLink: () => callbacks.copyThreadLink?.(rootId),
    },
    slots: {
      authorBadge: thread.isUnverified
        ? UnverifiedIdentityBadge(h, {
            onInspect: callbacks.onInspectGuestIdentity ? callbacks.onInspectGuestIdentity(rootId) : undefined,
          })
        : undefined,
      children: [replies, composer],
      deliveryControl,
    },
  })
}

// The animation's end is a DOM event the kit does not hand to handlers: this mount listens on the node (React's `onAnimationEnd` bubbled from the card too).
const ObserveDismissalEnd = Mount.makeStream('ObserveCommentThreadDismissalEnd', {}, (node: HTMLElement) =>
  Stream.callback<true>(
    Effect.fnUntraced(function* (queue) {
      const onAnimationEnd = (event: AnimationEvent) => {
        if (event.animationName.startsWith('artifact-viewer-v2-comment-thread-dismissal')) {
          Queue.offerUnsafe(queue, true)
        }
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => node.addEventListener('animationend', onAnimationEnd)),
        () => Effect.sync(() => node.removeEventListener('animationend', onAnimationEnd)),
      )
    }),
  ),
)

// A thread the rail keeps drawing while its dismissal animation plays: inert (no callbacks), and `onSettled` is sent when the animation ends.
const DismissingCommentThread = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly thread: ProjectedCommentThread
    readonly onSettled?: (() => NoInfer<Msg>) | undefined
    readonly renderDeliveryControl?: DeliveryControl<Msg> | undefined
  },
) => {
  const wrapper = h.div.key(input.thread.root.id).attr('aria-hidden', 'true').class('artifact-viewer-v2-comment-thread-dismissal')
  const onSettled = input.onSettled
  return (onSettled === undefined
    ? wrapper
    : wrapper.onMount(ObserveDismissalEnd().pipe(Mount.map(() => onSettled())))
  ).children(
    h.div.children(
      ThreadContent(h, {
        thread: input.thread,
        resolved: false,
        composerOpen: false,
        callbacks: {},
        renderDeliveryControl: input.renderDeliveryControl,
      }),
    ),
  )
}

// Shared rail/thread/reply composition used by authenticated and public adapters.
// `ArtifactCommentRailComposition(h, { threads, resolvedThreads, visibility, onVisibilityChange, replyComposerRootId, children?, footer?, railRef?, ...callbacks })` returns the rail's builder.
// React's `children` and `footer` are children (a value for `.children`), `railRef` is an `Html.ref(name, 'aside')`-style ref set on the rail, and each callback is the message to send.
// `onRequestDelete(request, triggerRef)` gets `ArtifactCommentDeleteTrigger.at(commentId)` in place of the element: focus it when the delete dialog closes.
// `renderDeliveryControl` returns what the caller draws with its own `h`. Without `onDismissalSettled` a dismissing card stays drawn.
export const ArtifactCommentRailComposition = <Msg, C extends View.Children<Msg>, F extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: ThreadCallbacks<Msg> & {
    readonly children?: C | undefined
    readonly threads: ProjectedCommentThread[]
    readonly resolvedThreads: ProjectedCommentThread[]
    readonly visibility: CommentVisibility
    readonly onVisibilityChange: (visibility: CommentVisibility) => NoInfer<Msg> | undefined
    readonly railRef?: Renderer.Ref<HTMLElement> | undefined
    readonly replyComposerRootId: string | null
    readonly renderDeliveryControl?: DeliveryControl<Msg> | undefined
    readonly dismissingThreads?: DismissingThread[] | undefined
    readonly onDismissalSettled?: ((rootId: string) => NoInfer<Msg>) | undefined
    readonly footer?: F | undefined
  },
) => {
  const { threads, resolvedThreads, visibility, onDismissalSettled } = input
  const railThreads = mergeDismissingThreads(
    visibleThreads(threads, resolvedThreads, visibility),
    visibility === 'resolved' ? [] : (input.dismissingThreads ?? []),
  )
  const emptyLabel = commentVisibilityEmptyLabel(visibility, {
    open: threads.length,
    resolved: resolvedThreads.length,
  })

  // Under Resolved every card is resolved, so the rail drops the resolved
  // dimming that tells resolved cards apart from open ones under All.
  const rail = ArtifactReviewRail(h, {
    class: visibility === 'resolved' ? 'artifact-viewer-v2-review-rail-resolved-only' : undefined,
    children: [],
  }).children(
    CommentVisibilityToggle(h, { value: visibility, onChange: input.onVisibilityChange }),
    input.children,
    emptyLabel && railThreads.length === 0
      ? h.p.class('artifact-viewer-v2-review-rail-empty').children(emptyLabel)
      : null,
    railThreads.map(({ thread, dismissing }) =>
      dismissing
        ? DismissingCommentThread(h, {
            thread,
            onSettled: onDismissalSettled ? () => onDismissalSettled(thread.root.id) : undefined,
            renderDeliveryControl: input.renderDeliveryControl,
          })
        : h.div
            .key(thread.root.id)
            .attr('data-thread-root-id', thread.root.id)
            .children(
              ThreadContent(h, {
                thread,
                resolved: isThreadResolved(thread),
                composerOpen: input.replyComposerRootId === thread.root.id,
                callbacks: input,
                renderDeliveryControl: input.renderDeliveryControl,
              }),
            ),
    ),
    input.footer,
  )
  return input.railRef ? rail.ref(input.railRef) : rail
}

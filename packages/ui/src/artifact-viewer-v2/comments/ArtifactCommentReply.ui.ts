import type { Renderer } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Schema } from 'effect'

import { AgentAvatarStack } from '../../components/agent-avatar-stack.ui'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '../../components/avatar.ui'
import { MarkdownRenderer } from '../../components/markdown-renderer.ui'
import { opaque } from '../../effect-ui/opaque'
import { formatRelativeTime, getInitials } from '../../lib/comment-utils'
import { cn } from '../../lib/utils'
import { ArtifactCommentEditForm } from '../compose/ArtifactCommentEditForm.ui'
import { ArtifactCommentActionsMenu } from './ArtifactCommentActionsMenu.ui'
import type { ArtifactCommentEditInput } from './ArtifactCommentThread.ui'
import { UnverifiedIdentityBadge } from './UnverifiedIdentityBadge.ui'

type EditComment = (input: ArtifactCommentEditInput) => unknown

export const ArtifactCommentReplyProps = Schema.Struct({
  authorName: Schema.String,
  authorAvatarUrl: Schema.NullOr(Schema.String),
  createdAt: opaque<bigint>(),
  contentText: Schema.String,
  createdByAgent: Schema.Boolean,
  isUnverified: Schema.optional(Schema.Boolean),
  // React's `onInspectIdentity !== undefined`: the badge is a button and `RequestedInspectIdentity` is sent.
  inspectable: Schema.optional(Schema.Boolean),
  active: Schema.Boolean,
  commentId: Schema.optional(Schema.String),
  contentJson: Schema.optional(opaque<ArtifactComment['content_json']>()),
  // It answers whether the edit was saved, which only a callback can say: a rejection shows the error.
  onEditComment: Schema.optional(opaque<EditComment>()),
  // React's `onDelete !== undefined`.
  deletable: Schema.optional(Schema.Boolean),
  // React's `onDelete(returnFocusElement)`: the ref is set on the menu's trigger so the caller can focus it when the delete dialog closes.
  deleteTriggerRef: Schema.optional(opaque<Renderer.Ref<HTMLButtonElement>>()),
})

export const ArtifactCommentReplyEvents = UiSchema.TaggedEnum({
  Activated: {},
  ChangedHover: { hovering: Schema.Boolean },
  RequestedInspectIdentity: {},
  RequestedDelete: {},
})

const ArtifactCommentReplyMessage = UiSchema.TaggedEnum({
  ClickedActivate: {},
  PressedActivateKey: {},
  ChangedHover: { hovering: Schema.Boolean },
  ClickedInspectIdentity: {},
  ClickedEdit: {},
  ClickedDelete: {},
  StartedEditing: {},
  CancelledEditing: {},
  StartedSaving: {},
  FinishedSaving: { saved: Schema.Boolean },
})

const SAVE_ERROR = 'Failed to save edit. Try again.'

// A reply beneath a root thread card. Draw it as `ArtifactCommentReply(h, { key: replyId, props: {...}, onEmit: {...} })`.
// `deleteTriggerRef` is an `Html.ref(name, 'button')` the caller focuses when the delete dialog closes.
export const ArtifactCommentReply = Html.component({
  name: 'ArtifactCommentReply',
  props: ArtifactCommentReplyProps,
  model: Schema.Struct({
    editing: Schema.Boolean,
    editPending: Schema.Boolean,
    editError: Schema.NullOr(Schema.String),
  }),
  message: ArtifactCommentReplyMessage,
  events: ArtifactCommentReplyEvents,
}).make({
  init: () => ({ editing: false, editPending: false, editError: null }),
  update: {
    ClickedActivate: ($) => $.emit(ArtifactCommentReplyEvents.Activated()),
    PressedActivateKey: ($) => $.emit(ArtifactCommentReplyEvents.Activated()),
    ChangedHover: ($, { hovering }) => $.emit(ArtifactCommentReplyEvents.ChangedHover({ hovering })),
    ClickedInspectIdentity: ($) => $.emit(ArtifactCommentReplyEvents.RequestedInspectIdentity()),
    ClickedEdit: ($) => $.evolve({ editError: null, editing: true }),
    ClickedDelete: ($) => $.emit(ArtifactCommentReplyEvents.RequestedDelete()),
    StartedEditing: ($) => $.evolve({ editing: true }),
    CancelledEditing: ($) => $.evolve({ editing: false, editError: null }),
    StartedSaving: ($) => $.evolve({ editPending: true, editError: null }),
    FinishedSaving: ($, { saved }) => $.evolve({ editPending: false, editError: saved ? null : SAVE_ERROR }),
  },
  view: (h, model) => {
    const {
      authorName,
      authorAvatarUrl,
      createdAt,
      contentText,
      createdByAgent,
      isUnverified,
      inspectable,
      active,
      commentId,
      contentJson = null,
      onEditComment,
      deletable,
      deleteTriggerRef,
    } = h.props
    const { editing, editPending, editError } = model

    const submitEdit = (onEdit: EditComment) => async (input: ArtifactCommentEditInput) => {
      await onEdit(input)
      return true
    }

    return h.article
      .class(cn('artifact-viewer-v2-comment-reply', active && 'artifact-viewer-v2-comment-reply-active'))
      .on('mouseenter', () => ArtifactCommentReplyMessage.ChangedHover({ hovering: true }))
      .on('mouseleave', () => ArtifactCommentReplyMessage.ChangedHover({ hovering: false }))
      .children(
        (onEditComment || deletable) && commentId && !editing
          ? ArtifactCommentActionsMenu(h, {
              key: 'actions',
              parent: h.div.class('artifact-viewer-v2-comment-actions-slot'),
              onEdit: onEditComment ? () => ArtifactCommentReplyMessage.ClickedEdit() : undefined,
              onDelete: deletable ? () => ArtifactCommentReplyMessage.ClickedDelete() : undefined,
              triggerRef: deleteTriggerRef,
            })
          : null,
        h.div
          .attrs({ role: 'button', tabindex: '0', 'aria-pressed': String(active) })
          .class('artifact-viewer-v2-comment-reply-target')
          .on('click', () => ArtifactCommentReplyMessage.ClickedActivate())
          .on(
            'keydown',
            ({ key }) => (key === 'Enter' || key === ' ' ? ArtifactCommentReplyMessage.PressedActivateKey() : undefined),
            { preventDefault: true },
          )
          .children(
            h.header
              .class('artifact-viewer-v2-comment-reply-header')
              .children(
                createdByAgent
                  ? AgentAvatarStack(h, {
                      key: 'agent-avatar',
                      authorDisplayName: authorName,
                      authorAvatarUrl: authorAvatarUrl ?? undefined,
                      authorFallbackId: authorName,
                      avatarClass: 'size-4',
                    })
                  : Avatar(h, {
                      key: 'avatar',
                      props: { src: authorAvatarUrl ?? undefined },
                      view: (avatar) =>
                        AvatarRoot(h, avatar, { class: 'size-4' }).children(
                          AvatarImage(h, avatar, { alt: authorName }),
                          AvatarFallback(h, avatar, { class: 'text-[8px]' })?.children(getInitials(authorName)),
                        ),
                    }),
                h.span.class('artifact-viewer-v2-comment-reply-author').children(authorName),
                isUnverified
                  ? UnverifiedIdentityBadge(h, {
                      onInspect: inspectable ? ArtifactCommentReplyMessage.ClickedInspectIdentity() : undefined,
                    })
                  : null,
                h.span.class('artifact-viewer-v2-comment-reply-time').children(formatRelativeTime(createdAt)),
              ),
            !editing
              ? h.div
                  .class('artifact-viewer-v2-comment-reply-body')
                  .children(
                    MarkdownRenderer(h, {
                      key: 'body',
                      props: { content: contentText, variant: 'pretty', preserveSingleLineBreaks: true },
                    }),
                  )
              : null,
          ),
        onEditComment && commentId
          ? ArtifactCommentEditForm(h, {
              key: commentId,
              props: {
                commentId,
                initialText: contentText,
                contentJson,
                editing,
                pending: editPending,
                error: editError,
                onSubmit: submitEdit(onEditComment),
              },
              onEmit: {
                RequestedStartEditing: () => ArtifactCommentReplyMessage.StartedEditing(),
                RequestedCancel: () => ArtifactCommentReplyMessage.CancelledEditing(),
                StartedSubmit: () => ArtifactCommentReplyMessage.StartedSaving(),
                FinishedSubmit: ({ saved }) => ArtifactCommentReplyMessage.FinishedSaving({ saved }),
              },
            })
          : null,
      )
  },
})

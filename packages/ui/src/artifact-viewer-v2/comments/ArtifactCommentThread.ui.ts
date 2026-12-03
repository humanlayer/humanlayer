import type { Renderer } from '@effect/ui'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Schema } from 'effect'
import { CircleCheck, FileSymlink } from 'lucide'

import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '../../components/avatar.ui'
import { Button } from '../../components/button.ui'
import { MarkdownRenderer } from '../../components/markdown-renderer.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/tooltip.ui'
import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { formatRelativeTime } from '../../lib/comment-utils'
import { cn } from '../../lib/utils'
import type { CommentKind } from '../anchor/types'
import { ArtifactCommentEditForm } from '../compose/ArtifactCommentEditForm.ui'
import { ArtifactCommentActionsMenu } from './ArtifactCommentActionsMenu.ui'
import { CommentOriginalText } from './CommentOriginalText.ui'

export interface ArtifactCommentEditInput {
  commentId: string
  contentText: string
  contentJson: ArtifactComment['content_json']
}

export const KIND_CHIP: Record<Exclude<CommentKind, 'comment'>, { label: string; className: string }> = {
  deletion: { label: 'Delete', className: 'artifact-viewer-v2-comment-thread-kind-deletion' },
  approval: { label: 'Approve', className: 'artifact-viewer-v2-comment-thread-kind-approval' },
}

export function getInitials(name: string): string {
  return name
    .split(' ')
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 2)
}

// A tooltip drawn in the top layer is not dimmed by the resolved card's opacity, as React's in-place one was; the resolved-only rail shows the card undimmed.
const DIMMED_TOOLTIP =
  '[.artifact-viewer-v2-comment-thread-resolved_&]:opacity-[0.72] [.artifact-viewer-v2-review-rail-resolved-only_.artifact-viewer-v2-comment-thread-resolved_&]:opacity-100'

type EditComment = (input: ArtifactCommentEditInput) => unknown

export const ArtifactCommentThreadProps = Schema.Struct({
  authorName: Schema.String,
  authorAvatarUrl: Schema.NullOr(Schema.String),
  createdAt: opaque<bigint>(),
  contentText: Schema.String,
  kind: Schema.Literals(['comment', 'deletion', 'approval']),
  active: Schema.Boolean,
  outdated: Schema.Boolean,
  originalText: Schema.optional(Schema.NullOr(Schema.String)),
  // React's `onJumpTo !== undefined`, `onReply !== undefined` and the like: the control is drawn when the flag is set.
  jumpable: Schema.optional(Schema.Boolean),
  jumpApproximate: Schema.optional(Schema.Boolean),
  resolved: Schema.optional(Schema.Boolean),
  replyable: Schema.optional(Schema.Boolean),
  resolvable: Schema.optional(Schema.Boolean),
  reopenable: Schema.optional(Schema.Boolean),
  deletable: Schema.optional(Schema.Boolean),
  copyLinkable: Schema.optional(Schema.Boolean),
  // The `deliveryControl` slot is filled.
  hasDeliveryControl: Schema.optional(Schema.Boolean),
  commentId: Schema.optional(Schema.String),
  contentJson: Schema.optional(opaque<ArtifactComment['content_json']>()),
  // It answers whether the edit was saved, which only a callback can say: a rejection shows the error.
  onEditComment: Schema.optional(opaque<EditComment>()),
  // React's `onDelete(returnFocusElement)`: the ref is set on the menu's trigger so the caller can focus it when the delete dialog closes.
  deleteTriggerRef: Schema.optional(opaque<Renderer.Ref<HTMLButtonElement>>()),
})

export const ArtifactCommentThreadEvents = UiSchema.TaggedEnum({
  Activated: {},
  ChangedHover: { hovering: Schema.Boolean },
  RequestedJumpTo: {},
  RequestedReply: {},
  RequestedResolve: {},
  RequestedReopen: {},
  RequestedDelete: {},
  RequestedCopyLink: {},
})

const ArtifactCommentThreadMessage = UiSchema.TaggedEnum({
  ClickedActivate: {},
  PressedActivateKey: {},
  ChangedHover: { hovering: Schema.Boolean },
  ClickedJump: {},
  ClickedResolveOrReopen: {},
  ClickedEdit: {},
  ClickedDelete: {},
  ClickedReply: {},
  ClickedCopyLink: {},
  StartedEditing: {},
  CancelledEditing: {},
  StartedSaving: {},
  FinishedSaving: { saved: Schema.Boolean },
})

const SAVE_ERROR = 'Failed to save edit. Try again.'

// The root comment of a thread in the review rail. Draw it as
// `ArtifactCommentThread(h, { key, props: {...}, onEmit: {...}, slots: { authorBadge, children, deliveryControl } })`. The three slots are optional;
// give `hasDeliveryControl` when `deliveryControl` is passed. `deleteTriggerRef` is an `Html.ref(name, 'button')` the caller focuses when the delete dialog closes.
export const ArtifactCommentThread = Html.component({
  name: 'ArtifactCommentThread',
  props: ArtifactCommentThreadProps,
  model: Schema.Struct({
    editing: Schema.Boolean,
    editPending: Schema.Boolean,
    editError: Schema.NullOr(Schema.String),
  }),
  message: ArtifactCommentThreadMessage,
  events: ArtifactCommentThreadEvents,
  slots: ['authorBadge', 'children', 'deliveryControl'],
}).make({
  init: () => ({ editing: false, editPending: false, editError: null }),
  update: {
    ClickedActivate: ($) => $.emit(ArtifactCommentThreadEvents.Activated()),
    PressedActivateKey: ($) => $.emit(ArtifactCommentThreadEvents.Activated()),
    ChangedHover: ($, { hovering }) => $.emit(ArtifactCommentThreadEvents.ChangedHover({ hovering })),
    ClickedJump: ($) => $.emit(ArtifactCommentThreadEvents.RequestedJumpTo()),
    ClickedResolveOrReopen: ($) =>
      $.emit(
        $.props.resolvable === true
          ? ArtifactCommentThreadEvents.RequestedResolve()
          : ArtifactCommentThreadEvents.RequestedReopen(),
      ),
    ClickedEdit: ($) => $.evolve({ editError: null, editing: true }),
    ClickedDelete: ($) => $.emit(ArtifactCommentThreadEvents.RequestedDelete()),
    ClickedReply: ($) => $.emit(ArtifactCommentThreadEvents.RequestedReply()),
    ClickedCopyLink: ($) => $.emit(ArtifactCommentThreadEvents.RequestedCopyLink()),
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
      kind,
      active,
      outdated,
      originalText,
      jumpable,
      jumpApproximate = false,
      resolved,
      replyable,
      resolvable,
      reopenable,
      deletable,
      copyLinkable,
      hasDeliveryControl,
      commentId,
      contentJson = null,
      onEditComment,
      deleteTriggerRef,
    } = h.props
    const { editing, editPending, editError } = model

    const chip = kind === 'comment' ? null : KIND_CHIP[kind]
    const hasActionsMenu = Boolean((onEditComment || deletable) && commentId && !editing)
    const hasHeaderActions = Boolean(jumpable || resolvable || reopenable || hasActionsMenu)
    const jumpLabel = jumpApproximate ? 'Jump to the approximate location' : 'Jump to the comment in the artifact'
    const resolveLabel = resolvable ? 'Resolve thread' : 'Reopen thread'

    const jumpButton = () =>
      Tooltip(h, {
        key: 'jump',
        props: {},
        view: (tooltip) =>
          TooltipTrigger(
            tooltip,
            Button(h, { type: 'button', variant: 'ghost', size: 'icon', class: 'size-6 shrink-0' })
              .on('click', () => ArtifactCommentThreadMessage.ClickedJump())
              // React stopped the pointer-down here so the thread behind it was not activated.
              .on('pointerdown', () => undefined)
              .attr('aria-label', jumpLabel)
              .children(
                Icon(h, 'FileSymlink', FileSymlink, { class: 'size-3.5' }),
                TooltipContent(h, tooltip, { class: DIMMED_TOOLTIP, children: [jumpLabel] }),
              ),
          ),
      })

    const resolveButton = () =>
      Tooltip(h, {
        key: 'resolve',
        props: {},
        view: (tooltip) =>
          TooltipTrigger(
            tooltip,
            Button(h, {
              type: 'button',
              variant: 'ghost',
              size: 'icon',
              class: cn(
                'size-6 shrink-0 text-[var(--terminal-success)] hover:border-[var(--terminal-success)]/50 hover:bg-[var(--terminal-success)]/10 hover:text-[var(--terminal-success)]',
                resolved && 'bg-[var(--terminal-success)]/15',
              ),
            })
              .on('click', () => ArtifactCommentThreadMessage.ClickedResolveOrReopen())
              .on('pointerdown', () => undefined)
              .attr('aria-label', resolveLabel)
              .children(
                Icon(h, 'CircleCheck', CircleCheck, { class: 'size-4' }),
                TooltipContent(h, tooltip, { class: DIMMED_TOOLTIP, children: [resolveLabel] }),
              ),
          ),
      })

    const actionsSlot = () => {
      const slot = h.div
        .class('artifact-viewer-v2-comment-actions-slot')
        .children(jumpable ? jumpButton() : null, resolvable || reopenable ? resolveButton() : null)
      if (!hasActionsMenu) {
        return slot
      }
      return ArtifactCommentActionsMenu(h, {
        key: 'actions',
        parent: slot,
        onEdit: onEditComment ? () => ArtifactCommentThreadMessage.ClickedEdit() : undefined,
        onDelete: deletable ? () => ArtifactCommentThreadMessage.ClickedDelete() : undefined,
        triggerRef: deleteTriggerRef,
      })
    }

    const submitEdit = (onEdit: EditComment) => async (input: ArtifactCommentEditInput) => {
      await onEdit(input)
      return true
    }

    const actionsRow = () =>
      h.div.class('artifact-viewer-v2-comment-thread-actions').children(
        replyable
          ? h.button
              .attr('type', 'button')
              .class('artifact-viewer-v2-comment-thread-action')
              .on('click', () => ArtifactCommentThreadMessage.ClickedReply())
              .children('Reply')
          : null,
        copyLinkable
          ? h.button
              .attr('type', 'button')
              .class('artifact-viewer-v2-comment-thread-action')
              .on('click', () => ArtifactCommentThreadMessage.ClickedCopyLink())
              .children('Copy link')
          : null,
        hasDeliveryControl
          ? h.div.class('artifact-viewer-v2-comment-thread-delivery').children(h.slots.deliveryControl)
          : null,
      )

    return h.article
      .class(
        cn(
          'artifact-viewer-v2-comment-thread',
          active && 'artifact-viewer-v2-comment-thread-active',
          resolved && 'artifact-viewer-v2-comment-thread-resolved',
          hasHeaderActions && 'artifact-viewer-v2-comment-thread-has-actions',
        ),
      )
      .on('mouseenter', () => ArtifactCommentThreadMessage.ChangedHover({ hovering: true }))
      .on('mouseleave', () => ArtifactCommentThreadMessage.ChangedHover({ hovering: false }))
      .children(
        hasHeaderActions ? actionsSlot() : null,
        h.div
          .attrs({ role: 'button', tabindex: '0', 'aria-pressed': String(active) })
          .class('artifact-viewer-v2-comment-thread-root')
          .on('click', () => ArtifactCommentThreadMessage.ClickedActivate())
          .on(
            'keydown',
            ({ key }) => (key === 'Enter' || key === ' ' ? ArtifactCommentThreadMessage.PressedActivateKey() : undefined),
            { preventDefault: true },
          )
          .children(
            h.header
              .class('artifact-viewer-v2-comment-thread-header')
              .children(
                Avatar(h, {
                  key: 'avatar',
                  props: { src: authorAvatarUrl ?? undefined },
                  view: (avatar) =>
                    AvatarRoot(h, avatar, { class: 'size-5' }).children(
                      AvatarImage(h, avatar, { alt: authorName }),
                      AvatarFallback(h, avatar, { class: 'text-[9px]' })?.children(getInitials(authorName)),
                    ),
                }),
                h.span.class('artifact-viewer-v2-comment-thread-author').children(authorName),
                h.slots.authorBadge,
                chip
                  ? h.span
                      .class(cn('artifact-viewer-v2-comment-thread-kind', chip.className))
                      .attr('aria-label', `${chip.label} verdict`)
                      .children(chip.label)
                  : null,
                h.span.class('artifact-viewer-v2-comment-thread-time').children(formatRelativeTime(createdAt)),
                outdated ? h.span.class('artifact-viewer-v2-comment-thread-outdated').children('Outdated') : null,
              ),
            !editing
              ? h.div
                  .class('artifact-viewer-v2-comment-thread-body')
                  .children(
                    MarkdownRenderer(h, {
                      key: 'body',
                      props: { content: contentText, variant: 'pretty', preserveSingleLineBreaks: true },
                    }),
                  )
              : null,
          ),
        outdated && originalText ? CommentOriginalText(h, { key: 'original-text', props: { text: originalText } }) : null,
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
                RequestedStartEditing: () => ArtifactCommentThreadMessage.StartedEditing(),
                RequestedCancel: () => ArtifactCommentThreadMessage.CancelledEditing(),
                StartedSubmit: () => ArtifactCommentThreadMessage.StartedSaving(),
                FinishedSubmit: ({ saved }) => ArtifactCommentThreadMessage.FinishedSaving({ saved }),
              },
            })
          : null,
        h.slots.children,
        replyable || copyLinkable || hasDeliveryControl ? actionsRow() : null,
      )
  },
})

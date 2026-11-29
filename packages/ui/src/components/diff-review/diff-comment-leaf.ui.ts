import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Ellipsis } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { clearDraftField, draftFieldStream, readDraft, writeDraftField } from '../../hooks/use-draft-field.ui'
import { getInitials } from '../../lib/comment-utils'
import type { ProjectableDiffComment } from '../../lib/diff-review/project-diff-comments'
import { draftSessionStorageKeys } from '../../lib/draft-session-storage-keys'
import { formatCompactRelativeTime, formatLocalAbsoluteTime, parseTimestamp } from '../../lib/time-format'
import { AgentAvatarStack } from '../agent-avatar-stack.ui'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '../avatar.ui'
import { Badge } from '../badge.ui'
import { Button } from '../button.ui'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../dropdown-menu.ui'
import { MarkdownRenderer } from '../markdown-renderer.ui'
import { ControlDiffCommentTextarea } from './diff-comment-composer.ui'
import type { DiffCommentLeafProps as ReactDiffCommentLeafProps } from './diff-comment-leaf'

type EditHandler = NonNullable<ReactDiffCommentLeafProps['onEdit']>

// `onEdit` answers whether the edit was accepted, which only a callback can say; the leaf stays in edit mode when it was not.
// `canCopyLink` and `canDelete` stand for React's `onCopyLink` and `onDelete` being given; the calls arrive as events.
export const DiffCommentLeafProps = Schema.Struct({
  comment: opaque<ProjectableDiffComment>(),
  outdated: Schema.optional(Schema.Boolean),
  currentUserId: Schema.optional(Schema.String),
  rootCommentId: Schema.String,
  canCopyLink: Schema.optional(Schema.Boolean),
  canDelete: Schema.optional(Schema.Boolean),
  onEdit: Schema.optional(opaque<EditHandler>()),
})
type DiffCommentLeafProps = typeof DiffCommentLeafProps.Type

export const DiffCommentLeafEvents = UiSchema.TaggedEnum({
  RequestedCopyLink: { rootCommentId: Schema.String },
  RequestedDelete: { commentId: Schema.String },
})

const DiffCommentLeafMessage = UiSchema.TaggedEnum({
  UpdatedDraft: { value: Schema.String },
  ChangedStoredDraft: { value: Schema.String },
  PickedAction: { value: Schema.String },
  PressedEscape: {},
  PressedSubmitShortcut: {},
  ClickedSave: {},
  ClickedDiscard: {},
  ObservedDeleted: {},
  CompletedSubmitEdit: { accepted: Schema.Boolean },
})

const getAuthorName = (comment: ProjectableDiffComment): string => {
  const name = [comment.author?.firstName, comment.author?.lastName].filter(Boolean).join(' ')
  return name || comment.author?.email || 'Unknown author'
}

const draftKeyOf = (props: DiffCommentLeafProps) => draftSessionStorageKeys.diffCommentEdit(props.comment.id)

const contentJson = (text: string): string =>
  JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

const WriteDiffCommentEditDraft = Command.make(
  'ui/WriteDiffCommentEditDraft',
  { args: { key: Schema.String, value: Schema.String } },
  ({ key, value }) =>
    Effect.sync(() => {
      writeDraftField(key, value)
      return Component.noop
    }),
)

const ClearDiffCommentEditDraft = Command.make(
  'ui/ClearDiffCommentEditDraft',
  { args: { key: Schema.String } },
  ({ key }) =>
    Effect.sync(() => {
      clearDraftField(key)
      return Component.noop
    }),
)

// A rejected promise leaves the edit open, as an answer of `false` does (React left it stuck on "Saving...").
const SubmitDiffCommentEdit = Command.make(
  'ui/SubmitDiffCommentEdit',
  {
    args: {
      onEdit: opaque<EditHandler>(),
      commentId: Schema.String,
      contentText: Schema.String,
      contentJson: Schema.String,
    },
  },
  ({ onEdit, commentId, contentText, contentJson }) =>
    Effect.tryPromise(() => onEdit({ commentId, contentText, contentJson })).pipe(
      Effect.match({
        onSuccess: (accepted) => DiffCommentLeafMessage.CompletedSubmitEdit({ accepted }),
        onFailure: () => DiffCommentLeafMessage.CompletedSubmitEdit({ accepted: false }),
      }),
    ),
)

const DiffCommentLeafDef = Html.component({
  name: 'UiDiffCommentLeaf',
  props: DiffCommentLeafProps,
  model: Schema.Struct({ draft: Schema.String, editing: Schema.Boolean, pending: Schema.Boolean }),
  message: DiffCommentLeafMessage,
  events: DiffCommentLeafEvents,
  restore: false,
})

const submitEdit = DiffCommentLeafDef.update(($) => {
  const text = $.model.draft.trim()
  const onEdit = $.props.onEdit
  if (!text || !onEdit || $.model.pending) {
    return $.model
  }
  return $.evolve({ pending: true }).run(
    SubmitDiffCommentEdit.make({
      onEdit,
      commentId: $.props.comment.id,
      contentText: text,
      contentJson: contentJson(text),
    }),
  )
})

const canEditOf = (props: DiffCommentLeafProps) =>
  !props.comment.is_deleted &&
  props.currentUserId === props.comment.created_by_user_id &&
  Boolean(props.onEdit && props.canDelete)

const MENU_ITEMS = {
  copyLink: 'copy-link',
  edit: 'edit',
  delete: 'delete',
} as const

// The port of `DiffCommentLeaf`. Draw it as `DiffCommentLeaf(h, { key, props: {...}, onEmit: { RequestedCopyLink, RequestedDelete } })`; give each leaf its own `key`.
// The draft lives in sessionStorage under the same key as before.
export const DiffCommentLeaf = DiffCommentLeafDef.make({
  init: ({ props }) => ({ draft: readDraft(draftKeyOf(props)), editing: false, pending: false }),
  update: {
    UpdatedDraft: ($, { value }) =>
      $.evolve({ draft: value.trim() === '' ? '' : value }).run(
        WriteDiffCommentEditDraft.make({ key: draftKeyOf($.props), value }),
      ),
    ChangedStoredDraft: ($, { value }) => $.evolve({ draft: value }),
    PickedAction: ($, { value }) => {
      if (value === MENU_ITEMS.copyLink) {
        return $.emit(DiffCommentLeafEvents.RequestedCopyLink({ rootCommentId: $.props.rootCommentId }))
      }
      if (value === MENU_ITEMS.delete) {
        return $.emit(DiffCommentLeafEvents.RequestedDelete({ commentId: $.props.comment.id }))
      }
      if (value !== MENU_ITEMS.edit) {
        return $.model
      }
      if ($.model.draft.trim()) {
        return $.evolve({ editing: true })
      }
      return $.evolve({ editing: true, draft: $.props.comment.content_text }).run(
        WriteDiffCommentEditDraft.make({ key: draftKeyOf($.props), value: $.props.comment.content_text }),
      )
    },
    PressedEscape: ($) => $.evolve({ editing: false }),
    PressedSubmitShortcut: submitEdit,
    ClickedSave: submitEdit,
    ClickedDiscard: ($) =>
      $.evolve({ editing: false, draft: '' }).run(ClearDiffCommentEditDraft.make({ key: draftKeyOf($.props) })),
    ObservedDeleted: ($) =>
      $.evolve({ editing: false, draft: '' }).run(ClearDiffCommentEditDraft.make({ key: draftKeyOf($.props) })),
    CompletedSubmitEdit: ($, { accepted }) =>
      accepted
        ? $.evolve({ pending: false, editing: false, draft: '' }).run(
            ClearDiffCommentEditDraft.make({ key: draftKeyOf($.props) }),
          )
        : $.evolve({ pending: false }),
  },
  subscriptions: ({ props }) => [
    Subscription.make('stored-draft', [draftKeyOf(props)], ([key]) =>
      draftFieldStream(key).pipe(Stream.map((value) => DiffCommentLeafMessage.ChangedStoredDraft({ value }))),
    ),
    // React's effect on `is_deleted`: a deleted comment drops its edit and its draft.
    ...(props.comment.is_deleted
      ? [Subscription.make('deleted', [props.comment.id], () => Stream.make(DiffCommentLeafMessage.ObservedDeleted()))]
      : []),
  ],
  view: (h, model) => {
    const { comment, outdated = false, rootCommentId } = h.props
    const authorName = getAuthorName(comment)
    const createdAt = parseTimestamp(comment.created_at)
    const canEdit = canEditOf(h.props)
    const canCopyLink = h.props.canCopyLink === true
    const hasStoredDraft = model.draft.trim() !== ''

    const author = h.div
      .class('flex min-w-0 max-w-full items-center gap-2')
      .children(
        comment.created_by_agent
          ? AgentAvatarStack(h, {
              authorDisplayName: authorName,
              authorAvatarUrl: comment.author?.profilePictureUrl,
              authorFallbackId: comment.created_by_user_id,
              avatarClass: 'size-5',
              class: 'shrink-0',
            })
          : Avatar(h, {
              props: { src: comment.author?.profilePictureUrl ?? '' },
              view: (avatar) =>
                AvatarRoot(h, avatar, { class: 'size-5 shrink-0 border border-border' }).children(
                  AvatarImage(h, avatar, { alt: authorName, class: 'absolute inset-0 object-cover' }),
                  AvatarFallback(h, avatar, { class: 'text-[8px]' })?.children(getInitials(authorName)),
                ),
            }),
        h.span.class('min-w-[5ch] truncate font-medium text-foreground').attr('title', authorName).children(authorName),
      )

    const meta = h.div
      .class('flex min-w-0 items-center gap-2')
      .children(
        h.time
          .class('shrink-0')
          .attrs({ datetime: createdAt?.toISOString(), title: formatLocalAbsoluteTime(comment.created_at) })
          .children(formatCompactRelativeTime(comment.created_at)),
        outdated
          ? Badge(h, {
              variant: 'outline',
              class: 'shrink-0 border-[var(--terminal-warning)]/50 text-[10px] uppercase text-[var(--terminal-warning)]',
            }).children('Outdated')
          : null,
        !model.editing && hasStoredDraft ? h.span.class('min-w-0 truncate italic').children('Edit in progress') : null,
      )

    const headerRow = h.div.class('mb-2 flex min-w-0 items-start gap-2 text-xs text-muted-foreground')
    const identity = h.div
      .class('flex min-h-6 min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1')
      .children(author, meta)

    const header =
      !comment.is_deleted && (canCopyLink || canEdit)
        ? DropdownMenu(h, {
            props: {
              items: [
                ...(canCopyLink ? [{ value: MENU_ITEMS.copyLink, label: 'Copy link' }] : []),
                ...(canEdit ? [{ value: MENU_ITEMS.edit, label: 'Edit' }] : []),
                ...(canEdit ? [{ value: MENU_ITEMS.delete, label: 'Delete' }] : []),
              ],
              align: 'end',
            },
            onEmit: {
              RequestedOpen: () => undefined,
              RequestedClose: () => undefined,
              Picked: ({ value }) => DiffCommentLeafMessage.PickedAction({ value }),
            },
            view: (menu) =>
              headerRow.children(
                identity,
                DropdownMenuContent(h, menu, {
                  children: [
                    canCopyLink
                      ? DropdownMenuItem(h, menu, { value: MENU_ITEMS.copyLink, children: ['Copy link'] })
                      : null,
                    canEdit ? DropdownMenuItem(h, menu, { value: MENU_ITEMS.edit, children: ['Edit'] }) : null,
                    canEdit
                      ? DropdownMenuItem(h, menu, {
                          value: MENU_ITEMS.delete,
                          class: 'text-destructive',
                          children: ['Delete'],
                        })
                      : null,
                  ],
                }),
                DropdownMenuTrigger(
                  menu,
                  Button(h, { variant: 'ghost', size: 'icon', class: 'ml-auto size-6 shrink-0' }).attr(
                    'aria-label',
                    'Open comment actions',
                  ),
                ).children(Icon(h, 'Ellipsis', Ellipsis, { class: 'size-3.5' })),
              ),
          })
        : headerRow.children(identity)

    const body = () => {
      if (model.editing) {
        return h.div.children(
          h.textarea
            .value(model.draft)
            .attr('aria-label', 'Edit diff comment')
            .class(
              'min-h-16 w-full resize-y border border-input bg-background px-2 py-1.5 text-sm outline-none focus:border-ring',
            )
            .on('input', ({ value }) => DiffCommentLeafMessage.UpdatedDraft({ value }))
            .on(
              'keydown',
              ({ key, meta, ctrl }) =>
                key === 'Enter' && (meta || ctrl) ? DiffCommentLeafMessage.PressedSubmitShortcut() : undefined,
              { preventDefault: true },
            )
            .onMount(ControlDiffCommentTextarea().pipe(Mount.map(() => DiffCommentLeafMessage.PressedEscape()))),
          h.div
            .class('mt-2 flex flex-wrap justify-end gap-2')
            .children(
              Button(h, { type: 'button', variant: 'ghost', size: 'sm' })
                .on('click', DiffCommentLeafMessage.ClickedDiscard())
                .children('Discard'),
              Button(h, { type: 'button', size: 'sm' })
                .disabled(model.pending || !hasStoredDraft)
                .on('click', DiffCommentLeafMessage.ClickedSave())
                .children(model.pending ? 'Saving...' : 'Save'),
            ),
        )
      }
      if (comment.is_deleted) {
        return h.p.class('text-sm italic text-muted-foreground').children('Comment deleted')
      }
      return h.div
        .class(
          'text-sm [&_.prose-pretty]:max-w-none [&_.prose-pretty]:!pb-0 [&_.prose-pretty]:!text-sm [&_.prose-pretty]:!leading-normal [&_.prose-pretty_p]:!my-0 [&_.prose-pretty_p]:!leading-normal',
        )
        .children(
          MarkdownRenderer(h, {
            props: { content: comment.content_text, variant: 'pretty' },
            onEmit: { ClickedLine: () => undefined },
          }),
        )
    }

    return h.div
      .class('min-w-0 px-4 py-3 outline-none hover:bg-accent/10 focus:bg-[var(--terminal-warning)]/20')
      .attrs({ 'data-diff-comment-id': comment.id, tabindex: '-1' })
      .children(header, body())
  },
})

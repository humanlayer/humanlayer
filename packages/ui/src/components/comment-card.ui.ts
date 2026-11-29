import type { View } from '@effect/ui'
import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { MenuItem } from '@effect/ui-kit/Menu'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Check, Ellipsis, FoldVertical, Pencil, X } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'
import { clearDraftField, draftFieldStream, readDraft, writeDraftField } from '../hooks/use-draft-field.ui'
import {
  formatCommentForLlm,
  formatRelativeTime,
  getInitials,
  type GetMarkdownContextForComment,
} from '../lib/comment-utils'
import { draftSessionStorageKeys } from '../lib/draft-session-storage-keys'
import { cn } from '../lib/utils'
import { AgentAvatarStack } from './agent-avatar-stack.ui'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from './avatar.ui'
import { Badge } from './badge.ui'
import { Button } from './button.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './dropdown-menu.ui'
import { KeyboardShortcut } from './keyboard-shortcut.ui'
import { MarkdownRenderer } from './markdown-renderer.ui'
import { Tooltip, TooltipContent } from './tooltip.ui'

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

// @uidotdev/usehooks' useCopyToClipboard: the async clipboard API, then a hidden textarea and execCommand.
const oldSchoolCopy = (text: string) => {
  const textarea = document.createElement('textarea')
  textarea.value = text
  document.body.appendChild(textarea)
  textarea.select()
  document.execCommand('copy')
  document.body.removeChild(textarea)
}

export const CopyCommentText = Command.make('ui/CopyCommentText', { args: { text: Schema.String } }, ({ text }) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
    Effect.catch(() => Effect.sync(() => oldSchoolCopy(text))),
    Effect.as(Component.noop),
  ),
)

export const WriteCommentEditDraft = Command.make(
  'ui/WriteCommentEditDraft',
  { args: { key: Schema.String, value: Schema.String } },
  ({ key, value }) =>
    Effect.sync(() => {
      writeDraftField(key, value)
      return Component.noop
    }),
)

export const ClearCommentEditDraft = Command.make('ui/ClearCommentEditDraft', { args: { key: Schema.String } }, ({ key }) =>
  Effect.sync(() => {
    clearDraftField(key)
    return Component.noop
  }),
)

// An icon button inside a bottom tooltip with a 400 ms delay (Radix `<Tooltip.Provider delayDuration={400}>` around `<Tooltip.Trigger asChild>`).
// `onClick` is the message; the press is not passed on to ancestors, as `stopPropagation` did for click and pointerdown.
const IconTooltipButton = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  input: {
    readonly key: string
    readonly variant: 'ghost' | 'secondary'
    readonly class: string
    readonly ariaLabel?: string | undefined
    readonly onClick: Msg
    readonly icon: ReturnType<typeof Icon<Msg>>
    readonly stopPress: boolean
    readonly content: C
  },
) =>
  Tooltip(h, {
    key: input.key,
    props: { delayDuration: 400, side: 'bottom' },
    view: (tooltip) => {
      const button = Button(h, { variant: input.variant, size: 'icon', class: input.class })
        .attr('aria-label', input.ariaLabel)
        .on('click', input.onClick)
      return tooltip
        .trigger(input.stopPress ? button.on('pointerdown', () => undefined) : button)
        .attr('data-state', tooltip.open ? 'delayed-open' : 'closed')
        .children(input.icon, TooltipContent(h, tooltip, { children: input.content }))
    },
  })

// ---------------------------------------------------------------------------
// The edit form
// ---------------------------------------------------------------------------

export const CommentEditFormProps = Schema.Struct({
  commentId: Schema.String,
  initialText: Schema.String,
  isReply: Schema.Boolean,
})

export const CommentEditFormEvents = UiSchema.TaggedEnum({
  Cancelled: {},
  Submitted: { trimmed: Schema.String },
})

const CommentEditFormMessage = UiSchema.TaggedEnum({
  UpdatedValue: { value: Schema.String },
  PressedSubmitShortcut: {},
  PressedEscape: {},
  ClickedCancel: {},
  ClickedSave: {},
})

// One mount does what the textarea needs from its node (an element takes one): focus with the cursor at the end, and Escape caught in the capture phase, before any bubbling-phase hotkey listener sees it.
const ControlCommentEditTextarea = Mount.makeStream('ControlCommentEditTextarea', {}, (node: HTMLTextAreaElement) =>
  Stream.callback<{ readonly escaped: true }>(
    Effect.fnUntraced(function* (queue) {
      yield* Effect.sync(() => {
        node.focus()
        const length = node.value.length
        node.setSelectionRange(length, length)
      })
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && node === document.activeElement) {
          event.stopImmediatePropagation()
          event.preventDefault()
          Queue.offerUnsafe(queue, { escaped: true })
        }
      }
      yield* Effect.acquireRelease(
        Effect.sync(() => document.addEventListener('keydown', onKeyDown, { capture: true })),
        () => Effect.sync(() => document.removeEventListener('keydown', onKeyDown, { capture: true })),
      )
    }),
  ),
)

const CommentEditFormDef = Html.component({
  name: 'CommentEditForm',
  props: CommentEditFormProps,
  model: Schema.Struct({ value: Schema.String }),
  message: CommentEditFormMessage,
  events: CommentEditFormEvents,
})

const editDraftKey = (commentId: string) => draftSessionStorageKeys.edit(commentId)

// Cancelling, and submitting nothing, both discard the draft.
const cancel = CommentEditFormDef.update(($) =>
  $.run(ClearCommentEditDraft.make({ key: editDraftKey($.props.commentId) })).emit(CommentEditFormEvents.Cancelled()),
)

const submit = CommentEditFormDef.update(($) => {
  const trimmed = $.model.value.trim()
  if (trimmed === '') {
    return $.run(ClearCommentEditDraft.make({ key: editDraftKey($.props.commentId) })).emit(
      CommentEditFormEvents.Cancelled(),
    )
  }
  return $.run(ClearCommentEditDraft.make({ key: editDraftKey($.props.commentId) })).emit(
    CommentEditFormEvents.Submitted({ trimmed }),
  )
})

// Per-comment sessionStorage draft so an in-progress edit survives navigation/reload: seeded from the saved draft, else the existing text.
// After that the editor owns its value, so clearing the field stays empty rather than reverting.
export const CommentEditForm = CommentEditFormDef.make({
  init: ($) => $.set({ value: readDraft(editDraftKey($.props.commentId)) || $.props.initialText }),
  update: {
    UpdatedValue: ($, { value }) =>
      $.evolve({ value }).run(WriteCommentEditDraft.make({ key: editDraftKey($.props.commentId), value })),
    PressedSubmitShortcut: submit,
    PressedEscape: cancel,
    ClickedCancel: cancel,
    ClickedSave: submit,
  },
  view: (h, model) =>
    h.div
      .class(cn('flex items-end gap-1.5', h.props.isReply && 'pl-4'))
      .children(
        h.textarea
          .value(model.value)
          .attr('rows', '3')
          .class(
            'min-w-0 flex-1 resize-none border border-input bg-background px-2 py-1 text-sm placeholder:text-muted-foreground/40 focus:outline-none field-sizing-content overflow-y-auto min-h-[4.5rem]',
          )
          .on('input', ({ value }) => CommentEditFormMessage.UpdatedValue({ value }))
          .on(
            'keydown',
            ({ key, meta, ctrl }) =>
              key === 'Enter' && (meta || ctrl) ? CommentEditFormMessage.PressedSubmitShortcut() : undefined,
            { preventDefault: true },
          )
          .onMount(ControlCommentEditTextarea().pipe(Mount.map(() => CommentEditFormMessage.PressedEscape()))),
        IconTooltipButton(h, {
          key: 'cancel',
          variant: 'ghost',
          class: 'h-6 w-6 shrink-0 mb-[2px]',
          onClick: CommentEditFormMessage.ClickedCancel(),
          icon: Icon(h, 'X', X, { class: 'h-3.5 w-3.5' }),
          stopPress: false,
          content: [
            h.p.class('flex items-center gap-1').children('Cancel ', KeyboardShortcut(h, { size: 'xs' }).children('ESC')),
          ],
        }),
        IconTooltipButton(h, {
          key: 'save',
          variant: 'ghost',
          class: 'h-6 w-6 shrink-0 mb-[2px]',
          ariaLabel: 'Save',
          onClick: CommentEditFormMessage.ClickedSave(),
          icon: Icon(h, 'Check', Check, { class: 'h-3.5 w-3.5' }),
          stopPress: false,
          content: [
            h.p
              .class('flex items-center gap-1')
              .children('Save ', KeyboardShortcut(h, { size: 'xs' }).children('⌘+ENTER')),
          ],
        }),
      ),
})

// ---------------------------------------------------------------------------
// The card
// ---------------------------------------------------------------------------

// React's optional callback props, as flags: each one the parent gives shows its control.
export const CommentCardProps = Schema.Struct({
  /** Artifact filename for XML wrapper tag */
  artifactFilename: Schema.optional(Schema.String),
  comment: opaque<ArtifactComment>(),
  currentUserId: Schema.String,
  authorDisplayName: Schema.optional(Schema.String),
  authorAvatarUrl: Schema.optional(Schema.String),
  isReply: Schema.optional(Schema.Boolean),
  /** Hide the highlighted text quote block (parent thread shows line badge instead) */
  hideHighlightedText: Schema.optional(Schema.Boolean),
  /** Whether the comment's anchor block could not be found in the current document */
  isOutdated: Schema.optional(Schema.Boolean),
  /** Lazily resolve markdown block context for a comment; called when the comment is formatted for the agent. */
  getMarkdownContextForComment: Schema.optional(opaque<GetMarkdownContextForComment>()),
  // `onEdit`, `onDelete`, `onResolve`, `onUnresolve`, `onCollapse` were given.
  canEdit: Schema.optional(Schema.Boolean),
  canDelete: Schema.optional(Schema.Boolean),
  canResolve: Schema.optional(Schema.Boolean),
  canUnresolve: Schema.optional(Schema.Boolean),
  canCollapse: Schema.optional(Schema.Boolean),
  // `onCopyThreadForLlm`, `onAppendToAgentInput`, `onSendThreadToAgent`, `onSendThreadToAgentAndResolve` were given.
  canCopyThreadForLlm: Schema.optional(Schema.Boolean),
  canAppendToAgentInput: Schema.optional(Schema.Boolean),
  canSendThreadToAgent: Schema.optional(Schema.Boolean),
  canSendThreadToAgentAndResolve: Schema.optional(Schema.Boolean),
})

export const CommentCardEvents = UiSchema.TaggedEnum({
  Deleted: { commentId: Schema.String },
  Edited: { commentId: Schema.String, contentText: Schema.String, contentJson: Schema.String },
  Resolved: { commentId: Schema.String },
  Unresolved: { commentId: Schema.String },
  Collapsed: {},
  // The highlighted-text quote was clicked: focus the reply editor.
  ClickedHighlight: {},
  RequestedCopyThreadForLlm: {},
  // The comment, formatted for the agent, to append to the agent input.
  RequestedAppendToAgentInput: { text: Schema.String },
  RequestedSendThreadToAgent: {},
  RequestedSendThreadToAgentAndResolve: {},
})

const CommentCardMessage = UiSchema.TaggedEnum({
  ClickedEditInProgress: {},
  ClickedEdit: {},
  ClickedResolve: {},
  ClickedCollapse: {},
  ClickedHighlight: {},
  ClickedToggleExpanded: {},
  MeasuredContent: { clamped: Schema.Boolean },
  ChangedEditDraft: { value: Schema.String },
  CancelledEditForm: {},
  SubmittedEditForm: { trimmed: Schema.String },
  PickedMenuItem: { value: Schema.String },
})

const CommentCardDef = Html.component({
  name: 'CommentCard',
  props: CommentCardProps,
  model: Schema.Struct({
    isExpanded: Schema.Boolean,
    isClamped: Schema.Boolean,
    isEditing: Schema.Boolean,
    // The saved edit draft, reactive: shows the "edit in progress" hint.
    editDraft: Schema.String,
  }),
  message: CommentCardMessage,
  events: CommentCardEvents,
})

type CommentCardPropsType = Schema.Schema.Type<typeof CommentCardProps>

const authorFallbackOf = (comment: ArtifactComment) =>
  comment.anonymous_guest_name ?? comment.created_by_user_id ?? comment.anonymous_author_id ?? 'Guest'

// Measures the clamped content: on each change of what it shows, when its size changes, and when its content changes (the markdown child draws after the mount).
const MeasureCommentContent = Mount.makeStream(
  'MeasureCommentContent',
  { args: { isExpanded: Schema.Boolean, text: Schema.String } },
  (node: HTMLDivElement, _args, changes) =>
    Stream.callback<boolean>(
      Effect.fnUntraced(function* (queue) {
        let last = false
        const check = () => {
          const clamped = node.scrollHeight > node.clientHeight
          if (clamped !== last) {
            last = clamped
            Queue.offerUnsafe(queue, clamped)
          }
        }
        const resizeObserver = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(check)
        const mutationObserver = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(check)
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            resizeObserver?.disconnect()
            mutationObserver?.disconnect()
          }),
        )
        resizeObserver?.observe(node)
        mutationObserver?.observe(node, { childList: true, subtree: true, characterData: true })
        yield* Stream.runForEach(changes, () => Effect.sync(check)).pipe(Effect.forkScoped)
      }),
    ),
)

// Every item the menu draws, in draw order; the owner needs them up front.
const menuEntries = (props: CommentCardPropsType): ReadonlyArray<MenuItem> => {
  const entries: Array<MenuItem> = [
    { value: 'copy', label: 'Copy' },
    { value: 'copy-for-agent', label: 'Copy for Agent' },
  ]
  if (props.canCopyThreadForLlm === true) {
    entries.push({ value: 'copy-thread', label: 'Copy Thread for Agent' })
  }
  if (props.canAppendToAgentInput === true) {
    entries.push(
      { value: 'send-comment', label: 'Send comment to agent' },
      { value: 'send-comment-and-resolve', label: 'Send comment to agent and resolve' },
    )
    if (props.canSendThreadToAgent === true) {
      entries.push(
        { value: 'send-thread', label: 'Send thread to agent' },
        { value: 'send-thread-and-resolve', label: 'Send thread to agent and resolve' },
      )
    }
  }
  if (props.canUnresolve === true && props.comment.is_resolved) {
    entries.push({ value: 'unresolve', label: 'Unresolve' })
  }
  if (props.comment.created_by_user_id === props.currentUserId && props.canDelete === true) {
    entries.push({ value: 'delete', label: 'Delete' })
  }
  return entries
}

const formatted = (props: CommentCardPropsType) =>
  formatCommentForLlm({
    artifactFilename: props.artifactFilename,
    commentId: props.comment.id,
    markdownContext: props.getMarkdownContextForComment?.(props.comment.id),
    authorName: props.authorDisplayName ?? authorFallbackOf(props.comment),
    commentText: props.comment.content_text,
    isResolved: props.comment.is_resolved,
  })

// Draw it as `CommentCard(h, { key?, props: { comment, currentUserId, ... }, onEmit })`. Each `onX` callback the React card took is a `canX` prop (so its control shows) and an event.
// The card is a block with `p-3`; a parent that styles its children (`divide-y`) sees the card's own root.
export const CommentCard = CommentCardDef.make({
  init: ($) =>
    $.set({
      isExpanded: false,
      isClamped: false,
      isEditing: false,
      editDraft: readDraft(editDraftKey($.props.comment.id)),
    }),
  update: {
    ClickedEditInProgress: ($) => $.evolve({ isEditing: true }),
    ClickedEdit: ($) => $.evolve({ isEditing: true }),
    ClickedResolve: ($) => $.emit(CommentCardEvents.Resolved({ commentId: $.props.comment.id })),
    ClickedCollapse: ($) => $.emit(CommentCardEvents.Collapsed()),
    ClickedHighlight: ($) => $.emit(CommentCardEvents.ClickedHighlight()),
    ClickedToggleExpanded: ($) => $.evolve({ isExpanded: (expanded) => !expanded }),
    MeasuredContent: ($, { clamped }) => $.evolve({ isClamped: clamped }),
    ChangedEditDraft: ($, { value }) => $.evolve({ editDraft: value }),
    CancelledEditForm: ($) => $.evolve({ isEditing: false }),
    SubmittedEditForm: ($, { trimmed }) => {
      const { comment } = $.props
      const closed = $.evolve({ isEditing: false })
      if (trimmed === comment.content_text || $.props.canEdit !== true) {
        return closed
      }
      const contentJson = JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: trimmed }] }],
      })
      return closed.emit(CommentCardEvents.Edited({ commentId: comment.id, contentText: trimmed, contentJson }))
    },
    PickedMenuItem: ($, { value }) => {
      const { comment } = $.props
      switch (value) {
        case 'copy':
          return $.run(CopyCommentText.make({ text: comment.content_text }))
        case 'copy-for-agent':
          return $.run(CopyCommentText.make({ text: formatted($.props) }))
        case 'copy-thread':
          return $.emit(CommentCardEvents.RequestedCopyThreadForLlm())
        case 'send-comment':
          return $.emit(CommentCardEvents.RequestedAppendToAgentInput({ text: formatted($.props) }))
        case 'send-comment-and-resolve':
          return $.props.canResolve === true
            ? $.emit(
                CommentCardEvents.RequestedAppendToAgentInput({ text: formatted($.props) }),
                CommentCardEvents.Resolved({ commentId: comment.id }),
              )
            : $.emit(CommentCardEvents.RequestedAppendToAgentInput({ text: formatted($.props) }))
        case 'send-thread':
          return $.emit(CommentCardEvents.RequestedSendThreadToAgent())
        case 'send-thread-and-resolve':
          return $.props.canSendThreadToAgentAndResolve === true
            ? $.emit(CommentCardEvents.RequestedSendThreadToAgentAndResolve())
            : $.model
        case 'unresolve':
          return $.emit(CommentCardEvents.Unresolved({ commentId: comment.id }))
        case 'delete':
          return $.emit(CommentCardEvents.Deleted({ commentId: comment.id }))
        default:
          return $.model
      }
    },
  },
  subscriptions: ($) => [
    Subscription.make('edit-draft', [$.props.comment.id], ([commentId]) =>
      draftFieldStream(editDraftKey(commentId)).pipe(
        Stream.map((value) => CommentCardMessage.ChangedEditDraft({ value })),
      ),
    ),
  ],
  view: (h, model) => {
    const {
      comment,
      currentUserId,
      authorDisplayName,
      authorAvatarUrl,
      isReply = false,
      hideHighlightedText = false,
      isOutdated = false,
    } = h.props
    const isOwnComment = comment.created_by_user_id === currentUserId
    const canEdit = h.props.canEdit === true
    const hasEditDraft = model.editDraft.trim() !== ''
    const authorFallback = authorFallbackOf(comment)
    const { isExpanded, isClamped, isEditing } = model

    const entries = menuEntries(h.props)

    const isDeletable = isOwnComment && h.props.canDelete === true
    const canSend = h.props.canAppendToAgentInput === true
    const canSendThread = canSend && h.props.canSendThreadToAgent === true

    const actionsRow = DropdownMenu(h, {
      key: 'menu',
      props: { items: entries, align: 'end' },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => undefined,
        Picked: ({ value }) => CommentCardMessage.PickedMenuItem({ value }),
      },
      view: (menu) =>
        h.div
          .class('absolute top-2.5 right-2 flex items-center gap-0.5')
          .children(
            isOwnComment &&
              canEdit &&
              !isEditing &&
              hasEditDraft &&
              h.button
                .attr('type', 'button')
                .class(
                  'mr-0.5 shrink-0 cursor-pointer rounded-sm border border-border/50 px-1.5 py-0.5 text-[10px] italic text-muted-foreground/60 transition-colors hover:border-border hover:bg-muted/50 hover:text-foreground',
                )
                .on('click', CommentCardMessage.ClickedEditInProgress())
                .on('pointerdown', () => undefined)
                .children('edit in progress'),
            isOwnComment &&
              canEdit &&
              IconTooltipButton(h, {
                key: 'edit',
                variant: 'ghost',
                class: 'h-6 w-6',
                onClick: CommentCardMessage.ClickedEdit(),
                icon: Icon(h, 'Pencil', Pencil, { class: 'h-3.5 w-3.5' }),
                stopPress: true,
                content: ['Edit'],
              }),
            h.props.canResolve === true &&
              IconTooltipButton(h, {
                key: 'resolve',
                variant: 'ghost',
                class: 'h-6 w-6',
                onClick: CommentCardMessage.ClickedResolve(),
                icon: Icon(h, 'Check', Check, { class: 'h-3.5 w-3.5' }),
                stopPress: true,
                content: ['Mark as resolved'],
              }),
            DropdownMenuContent(h, menu, {
              children: [
                DropdownMenuItem(h, menu, { value: 'copy', children: ['Copy'] }),
                DropdownMenuItem(h, menu, { value: 'copy-for-agent', children: ['Copy for Agent'] }),
                h.props.canCopyThreadForLlm === true &&
                  DropdownMenuItem(h, menu, { value: 'copy-thread', children: ['Copy Thread for Agent'] }),
                canSend && DropdownMenuSeparator(h, menu).key('separator-send'),
                canSend && DropdownMenuItem(h, menu, { value: 'send-comment', children: ['Send comment to agent'] }),
                canSend &&
                  DropdownMenuItem(h, menu, {
                    value: 'send-comment-and-resolve',
                    children: ['Send comment to agent and resolve'],
                  }),
                canSendThread &&
                  DropdownMenuItem(h, menu, { value: 'send-thread', children: ['Send thread to agent'] }),
                canSendThread &&
                  DropdownMenuItem(h, menu, {
                    value: 'send-thread-and-resolve',
                    children: ['Send thread to agent and resolve'],
                  }),
                h.props.canUnresolve === true &&
                  comment.is_resolved &&
                  DropdownMenuItem(h, menu, { value: 'unresolve', children: ['Unresolve'] }),
                isDeletable && DropdownMenuSeparator(h, menu).key('separator-delete'),
                isDeletable &&
                  DropdownMenuItem(h, menu, { value: 'delete', class: 'text-destructive', children: ['Delete'] }),
              ],
            }),
            DropdownMenuTrigger(
              menu,
              Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6' })
                // An explicit id keeps the kit's trigger key stable when the closure runs more than once per render.
                .attr('id', h.id('comment-card-menu-trigger')),
            ).children(
              h.span.class('sr-only').children('Open menu'),
              Icon(h, 'Ellipsis', Ellipsis, { class: 'h-3.5 w-3.5' }),
            ),
            h.props.canCollapse === true &&
              IconTooltipButton(h, {
                key: 'collapse',
                variant: 'secondary',
                class: 'h-6 w-6 text-accent border-accent/50 bg-accent/10 hover:bg-accent/20',
                ariaLabel: 'Collapse comment',
                onClick: CommentCardMessage.ClickedCollapse(),
                icon: Icon(h, 'FoldVertical', FoldVertical, { class: 'h-3.5 w-3.5' }),
                stopPress: true,
                content: ['Collapse'],
              }),
          ),
    })

    const name = authorDisplayName ?? authorFallback

    const header = h.div
      .class('flex items-center gap-2 mb-3 pr-14 min-w-0')
      .children(
        comment.created_by_agent
          ? AgentAvatarStack(h, {
              key: 'agent-stack',
              authorDisplayName,
              authorAvatarUrl,
              authorFallbackId: authorFallback,
              avatarClass: 'size-5',
            })
          : Avatar(h, {
              key: 'author-avatar',
              props: { src: authorAvatarUrl ?? '' },
              view: (avatar) =>
                AvatarRoot(h, avatar, { class: 'size-5 shrink-0 border border-border' }).children(
                  AvatarImage(h, avatar, { alt: authorDisplayName ?? '', class: 'absolute inset-0 object-cover' }),
                  AvatarFallback(h, avatar, { class: 'text-[8px]' })?.children(getInitials(name)),
                ),
            }),
        h.span.class('text-sm font-medium truncate').children(name),
        h.span.class('text-xs text-muted-foreground shrink-0').children(formatRelativeTime(comment.created_at)),
        isOutdated &&
          Badge(h, {
            variant: 'outline',
            class: 'text-[var(--terminal-warning)] border-[var(--terminal-warning)]/50 text-[10px] uppercase shrink-0',
          }).children('OUTDATED'),
      )

    const highlight =
      comment.commented_upon_block_text && !hideHighlightedText
        ? h.button
            .attrs({ type: 'button', title: 'Click to reply' })
            .class(
              'mb-2 pl-3 border-l-2 border-muted text-xs text-muted-foreground font-mono whitespace-pre-line line-clamp-4 text-left cursor-pointer hover:border-foreground/40 transition-colors w-full',
            )
            .on('click', CommentCardMessage.ClickedHighlight())
            .children(comment.commented_upon_block_text)
        : null

    const body = isEditing
      ? CommentEditForm(h, {
          props: { commentId: comment.id, initialText: comment.content_text, isReply },
          onEmit: {
            Cancelled: () => CommentCardMessage.CancelledEditForm(),
            Submitted: ({ trimmed }) => CommentCardMessage.SubmittedEditForm({ trimmed }),
          },
        })
      : [
          h.div
            .class(
              cn(
                'text-sm [&_.prose-terminal]:pb-0',
                isReply && 'pl-4',
                !isExpanded && 'line-clamp-6',
                isExpanded && 'max-h-[50vh] overflow-y-auto',
              ),
            )
            .onMount(
              MeasureCommentContent({ isExpanded, text: comment.content_text }).pipe(
                Mount.map((clamped) => CommentCardMessage.MeasuredContent({ clamped })),
              ),
            )
            .children(
              MarkdownRenderer(h, {
                props: { content: comment.content_text },
                onEmit: { ClickedLine: () => undefined },
              }),
            ),
          (isClamped || isExpanded) &&
            h.button
              .attr('type', 'button')
              .class('text-xs text-accent cursor-pointer hover:underline hover:text-accent/80 transition-colors mt-1')
              .on('click', CommentCardMessage.ClickedToggleExpanded())
              .children(isExpanded ? 'Show less' : 'Show more'),
        ]

    return h.div.class('relative p-3').children(actionsRow, header, highlight, body)
  },
})

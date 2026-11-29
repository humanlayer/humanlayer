import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { MessageSquare, X } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { getInitials } from '../lib/comment-utils'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from './avatar.ui'
import { Button } from './button.ui'
import { KeyboardShortcut } from './keyboard-shortcut.ui'
import { Tooltip, TooltipContent } from './tooltip.ui'

/**
 * Icon convention for comment UI, in this file and everywhere comments are shown:
 * `MessageSquare*` records a comment, `MessageSquareShare` delivers recorded
 * comments to the agent, and the `Send` paper plane is reserved for composers
 * that hand a message straight to the agent (session composer and friends).
 * A submit button here never sends anything to the agent, so it never uses `Send`.
 */
export const CommentEditorProps = Schema.Struct({
  /** Controlled value, owned by the parent (which holds the draft). */
  value: Schema.String,
  placeholder: Schema.optional(Schema.String),
  autoFocus: Schema.optional(Schema.Boolean),
  /** Renders the X button (tooltip "Discard"). */
  showDiscard: Schema.optional(Schema.Boolean),
  currentUserDisplayName: Schema.optional(Schema.String),
  currentUserAvatarUrl: Schema.optional(Schema.String),
  variant: Schema.optional(Schema.Literals(['default', 'inline-reply', 'inline-edit', 'block-comment'])),
  disabled: Schema.optional(Schema.Boolean),
  error: Schema.optional(Schema.NullOr(Schema.String)),
})

export const CommentEditorEvents = UiSchema.TaggedEnum({
  // Every keystroke; the parent persists the draft.
  Typed: { value: Schema.String },
  Submitted: { contentText: Schema.String, contentJson: Schema.String },
  // Soft close (Escape, Cancel): the draft is kept by the parent.
  Cancelled: {},
  // Explicit discard (X button): the parent bundles clear and close.
  Discarded: {},
})

const CommentEditorMessage = UiSchema.TaggedEnum({
  UpdatedValue: { value: Schema.String },
  PressedSubmitShortcut: {},
  ClickedSubmit: {},
  ClickedCancel: {},
  ClickedDiscard: {},
  PressedEscape: {},
})

// One mount does what the textarea needs from its node (an element takes one): focus with the cursor at the end when `autoFocus` turns on, and Escape caught in the capture phase, before any bubbling-phase hotkey listener sees it.
const ControlCommentEditorTextarea = Mount.makeStream(
  'ControlCommentEditorTextarea',
  { args: { autoFocus: Schema.Boolean, escapeEnabled: Schema.Boolean } },
  (node: HTMLTextAreaElement, _args, changes) =>
    Stream.callback<{ readonly escaped: true }>(
      Effect.fnUntraced(function* (queue) {
        let escapeEnabled = false
        let autoFocus: boolean | undefined
        const onKeyDown = (event: KeyboardEvent) => {
          if (event.key === 'Escape' && escapeEnabled && node === document.activeElement) {
            event.stopImmediatePropagation()
            event.preventDefault()
            node.blur()
            Queue.offerUnsafe(queue, { escaped: true })
          }
        }
        yield* Effect.acquireRelease(
          Effect.sync(() => document.addEventListener('keydown', onKeyDown, { capture: true })),
          () => Effect.sync(() => document.removeEventListener('keydown', onKeyDown, { capture: true })),
        )
        yield* Stream.runForEach(changes, (args) =>
          Effect.sync(() => {
            escapeEnabled = args.escapeEnabled
            if (args.autoFocus !== autoFocus) {
              autoFocus = args.autoFocus
              if (autoFocus) {
                node.focus()
                // A restored draft should continue where it left off, not at the start.
                const length = node.value.length
                node.setSelectionRange(length, length)
                // React's effect left a long draft showing from its start.
                node.scrollTop = 0
              }
            }
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

const CommentEditorDef = Html.component({
  name: 'CommentEditor',
  props: CommentEditorProps,
  model: Schema.Struct({}),
  message: CommentEditorMessage,
  events: CommentEditorEvents,
})

// The parent clears the draft (and resets its own value) on submit.
const submit = CommentEditorDef.update(($) => {
  const trimmed = $.props.value.trim()
  if (trimmed === '' || $.props.disabled === true) {
    return $.model
  }
  const contentJson = JSON.stringify({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: trimmed }] }],
  })
  return $.emit(CommentEditorEvents.Submitted({ contentText: trimmed, contentJson }))
})

export const CommentEditor = CommentEditorDef.make({
  init: () => ({}),
  update: {
    UpdatedValue: ($, { value }) => $.emit(CommentEditorEvents.Typed({ value })),
    PressedSubmitShortcut: submit,
    ClickedSubmit: submit,
    ClickedCancel: ($) => $.emit(CommentEditorEvents.Cancelled()),
    ClickedDiscard: ($) => $.emit(CommentEditorEvents.Discarded()),
    PressedEscape: ($) => $.emit(CommentEditorEvents.Cancelled()),
  },
  view: (h) => {
    const {
      value,
      placeholder = 'Reply...',
      autoFocus = false,
      showDiscard = false,
      currentUserDisplayName,
      currentUserAvatarUrl,
      variant = 'default',
      disabled = false,
      error,
    } = h.props
    const displayName = currentUserDisplayName || 'You'
    const empty = value.trim() === ''

    const textarea = h.textarea
      .value(value)
      .on('input', ({ value: next }) => CommentEditorMessage.UpdatedValue({ value: next }))
      .on('keydown', ({ key, meta, ctrl }) => (key === 'Enter' && (meta || ctrl) ? CommentEditorMessage.PressedSubmitShortcut() : undefined), {
        preventDefault: true,
      })
      .onMount(
        ControlCommentEditorTextarea({ autoFocus, escapeEnabled: !disabled }).pipe(
          Mount.map(() => CommentEditorMessage.PressedEscape()),
        ),
      )

    const discardButton = (class_: string, key: string) =>
      Tooltip(h, {
        key,
        props: { delayDuration: 400, side: 'bottom' },
        view: (tooltip) =>
          tooltip
            .trigger(
              Button(h, { variant: 'ghost', size: 'icon', class: class_ }).on('click', CommentEditorMessage.ClickedDiscard()),
            )
            .attr('data-state', tooltip.open ? 'delayed-open' : 'closed')
            .children(
              Icon(h, 'X', X, { class: 'h-3 w-3' }),
              TooltipContent(h, tooltip, { children: [h.p('Discard')] }),
            ),
      })

    if (variant === 'inline-edit') {
      return h.div.class('artifact-viewer-v2-comment-edit-form').children(
        textarea
          .attrs({ 'aria-label': 'Edit comment', rows: '3' })
          .disabled(disabled)
          .class('artifact-viewer-v2-comment-edit-textarea'),
        error ? h.p.attr('role', 'alert').class('artifact-viewer-v2-comment-edit-error').children(error) : null,
        h.div.class('artifact-viewer-v2-comment-edit-actions').children(
          Button(h, { variant: 'ghost', size: 'sm' }).on('click', CommentEditorMessage.ClickedCancel()).disabled(disabled).children('Cancel'),
          Button(h, { size: 'sm' })
            .on('click', CommentEditorMessage.ClickedSubmit())
            .disabled(disabled || empty)
            .children(disabled ? 'Saving' : 'Save'),
        ),
      )
    }

    if (variant === 'inline-reply') {
      return h.div.class('artifact-viewer-v2-inline-reply-editor').children(
        h.div.class('artifact-viewer-v2-inline-reply-input').children(
          Avatar(h, {
            key: 'avatar',
            props: { src: currentUserAvatarUrl },
            view: (avatar) =>
              AvatarRoot(h, avatar, { class: 'mt-1 size-6 shrink-0 self-start' }).children(
                AvatarImage(h, avatar, { alt: displayName }),
                AvatarFallback(h, avatar, { class: 'text-[9px]' })?.children(getInitials(displayName)),
              ),
          }),
          textarea.attr('placeholder', placeholder).attr('rows', '1').class('artifact-viewer-v2-inline-reply-textarea'),
        ),
        h.div.class('artifact-viewer-v2-inline-reply-actions').children(
          !empty && h.span.class('mr-auto text-[10px] italic text-muted-foreground/50').children('draft saved'),
          showDiscard && discardButton('h-5 w-5 shrink-0', 'discard'),
          Button(h, { size: 'sm' })
            .on('click', CommentEditorMessage.ClickedSubmit())
            .disabled(disabled || empty)
            .children(
              Icon(h, 'MessageSquare', MessageSquare, { class: 'h-3.5 w-3.5' }),
              'Reply',
              KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('⌘+Enter'),
            ),
        ),
      )
    }

    if (variant === 'block-comment') {
      return h.div.class('p-3').children(
        textarea
          .attr('placeholder', placeholder)
          .attr('rows', '3')
          .class(
            'min-w-0 w-full resize-none bg-transparent px-2 py-1 text-sm placeholder:text-muted-foreground/40 focus:outline-none field-sizing-content overflow-y-auto min-h-[4.5rem]',
          ),
        h.div.class('mt-2 flex items-center justify-between').children(
          !empty && h.span.class('text-[10px] italic text-muted-foreground/50').children('draft saved'),
          Button(h, { size: 'sm', class: 'ml-auto' })
            .disabled(disabled || empty)
            .on('click', CommentEditorMessage.ClickedSubmit())
            .children(
              Icon(h, 'MessageSquare', MessageSquare, { class: 'h-3.5 w-3.5' }),
              'Comment',
              KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('⌘+Enter'),
            ),
        ),
      )
    }

    return h.div.class('p-3').children(
      h.div.class('flex items-center gap-2 mb-3').children(
        h.span.class('text-sm font-medium truncate').children(displayName),
        !empty && h.span.class('text-[10px] italic text-muted-foreground/50 shrink-0').children('draft saved'),
        showDiscard && discardButton('h-5 w-5 shrink-0 ml-auto', 'discard'),
      ),
      h.div.class('flex items-end gap-1.5').children(
        textarea
          .attr('placeholder', placeholder)
          .attr('rows', '3')
          .class(
            'min-w-0 flex-1 resize-none border border-input bg-background px-2 py-1 text-sm placeholder:text-muted-foreground/40 focus:outline-none field-sizing-content overflow-y-auto min-h-[4.5rem]',
          ),
        Tooltip(h, {
          key: 'comment',
          props: { delayDuration: 400, side: 'bottom' },
          view: (tooltip) =>
            tooltip
              .trigger(
                Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6 shrink-0 mb-[2px]' })
                  .attr('aria-label', 'Comment')
                  .on('click', CommentEditorMessage.ClickedSubmit()),
              )
              .attr('data-state', tooltip.open ? 'delayed-open' : 'closed')
              .children(
                Icon(h, 'MessageSquare', MessageSquare, { class: 'h-3.5 w-3.5' }),
                TooltipContent(h, tooltip, {
                  children: [
                    h.p.class('flex items-center gap-1').children('Comment ', KeyboardShortcut(h, { size: 'xs' }).children('⌘+ENTER')),
                  ],
                }),
              ),
        }),
      ),
    )
  },
})

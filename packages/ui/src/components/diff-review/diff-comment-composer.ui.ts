import type { SelectedLineRange } from '@pierre/diffs'
import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { clearDraftField, draftFieldStream, readDraft, writeDraftField } from '../../hooks/use-draft-field.ui'
import { selectedLineRangeToAnchorPoints } from '../../lib/diff-review/diff-comment-anchor'
import { draftSessionStorageKeys } from '../../lib/draft-session-storage-keys'
import { Button } from '../button.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'

export interface DiffCommentComposerSubmission {
  readonly taskId: string
  readonly contentText: string
  readonly contentJson: string
  readonly anchor: {
    readonly v: 1
    readonly repoId: string
    readonly path: string
    readonly patchHash: string
    readonly sourceVersionId?: string
    readonly selectedDiff?: string
    readonly start: { readonly side: 'old' | 'new'; readonly line: number }
    readonly end: { readonly side: 'old' | 'new'; readonly line: number }
  }
}

const Submission = opaque<DiffCommentComposerSubmission>()

export const DiffCommentComposerProps = Schema.Struct({
  taskId: Schema.String,
  repoId: Schema.String,
  path: Schema.String,
  patchHash: Schema.String,
  /** Left-side version of the comparison on screen; omit when it is the file at task start. */
  sourceVersionId: Schema.optional(Schema.String),
  /** The selected rows of the comparison on screen, as built by `buildDiffCommentSelectedDiff`. */
  selectedDiff: Schema.optional(Schema.String),
  range: opaque<SelectedLineRange>(),
  // It answers whether the comment was accepted, which only a callback can say; the composer stays open when it was not.
  onSubmit: opaque<(submission: DiffCommentComposerSubmission) => Promise<boolean>>(),
})
type DiffCommentComposerProps = typeof DiffCommentComposerProps.Type

export const DiffCommentComposerEvents = UiSchema.TaggedEnum({
  // Escape, Discard, or a comment that was accepted.
  RequestedDismiss: {},
})

const DiffCommentComposerMessage = UiSchema.TaggedEnum({
  UpdatedDraft: { value: Schema.String },
  ChangedStoredDraft: { value: Schema.String },
  PressedEscape: {},
  PressedSubmitShortcut: {},
  ClickedSubmit: {},
  ClickedDiscard: {},
  CompletedSubmitComment: { accepted: Schema.Boolean },
})

const draftKeyOf = (props: DiffCommentComposerProps) => {
  const { start, end } = selectedLineRangeToAnchorPoints(props.range)
  return draftSessionStorageKeys.diffCommentRoot({
    taskId: props.taskId,
    repoId: props.repoId,
    path: props.path,
    start,
    end,
  })
}

const contentJson = (contentText: string): string =>
  JSON.stringify({
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: contentText }] }],
  })

const silent = () => Component.noop

const WriteDiffCommentDraft = Command.make(
  'ui/WriteDiffCommentDraft',
  { args: { key: Schema.String, value: Schema.String } },
  ({ key, value }) =>
    Effect.sync(() => {
      writeDraftField(key, value)
      return Component.noop
    }),
)

const ClearDiffCommentDraft = Command.make('ui/ClearDiffCommentDraft', { args: { key: Schema.String } }, ({ key }) =>
  Effect.sync(() => {
    clearDraftField(key)
    return Component.noop
  }),
)

// A rejected promise leaves the composer open, as an answer of `false` does (React left it stuck on "Commenting...").
const SubmitDiffComment = Command.make(
  'ui/SubmitDiffComment',
  { args: { submission: Submission, onSubmit: opaque<DiffCommentComposerProps['onSubmit']>() } },
  ({ submission, onSubmit }) =>
    Effect.tryPromise(() => onSubmit(submission)).pipe(
      Effect.match({
        onSuccess: (accepted) => DiffCommentComposerMessage.CompletedSubmitComment({ accepted }),
        onFailure: () => DiffCommentComposerMessage.CompletedSubmitComment({ accepted: false }),
      }),
    ),
)

// One mount does what the textarea needs from its node (an element takes one): focus on mount (React's `autoFocus`), and Escape caught in the capture phase before any bubbling-phase hotkey listener, as `stopPropagation` did.
export const ControlDiffCommentTextarea = Mount.makeStream(
  'ControlDiffCommentTextarea',
  {},
  (node: HTMLTextAreaElement) =>
    Stream.callback<{ readonly escaped: true }>(
      Effect.fnUntraced(function* (queue) {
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
        yield* Effect.sync(() => {
          node.focus()
          const length = node.value.length
          node.setSelectionRange(length, length)
        })
      }),
    ),
)

const DiffCommentComposerDef = Html.component({
  name: 'UiDiffCommentComposer',
  props: DiffCommentComposerProps,
  model: Schema.Struct({ draft: Schema.String, pending: Schema.Boolean }),
  message: DiffCommentComposerMessage,
  events: DiffCommentComposerEvents,
  restore: false,
})

const submit = DiffCommentComposerDef.update(($) => {
  const text = $.model.draft.trim()
  if (!text || $.model.pending) {
    return $.model
  }
  const { start, end } = selectedLineRangeToAnchorPoints($.props.range)
  return $.evolve({ pending: true }).run(
    SubmitDiffComment.make({
      onSubmit: $.props.onSubmit,
      submission: {
        taskId: $.props.taskId,
        contentText: text,
        contentJson: contentJson(text),
        anchor: {
          v: 1,
          repoId: $.props.repoId,
          path: $.props.path,
          patchHash: $.props.patchHash,
          sourceVersionId: $.props.sourceVersionId,
          selectedDiff: $.props.selectedDiff,
          start,
          end,
        },
      },
    }),
  )
})

// The port of `DiffCommentComposer`. Draw it as `DiffCommentComposer(h, { props: {...}, onEmit: { RequestedDismiss: () => msg } })`, and give it a `key` when the range changes.
// `onSubmit` is a prop, not an event: the composer needs the answer (`true` clears the draft and dismisses). The draft lives in sessionStorage under the same key as before.
export const DiffCommentComposer = DiffCommentComposerDef.make({
  init: ({ props }) => ({ draft: readDraft(draftKeyOf(props)), pending: false }),
  update: {
    UpdatedDraft: ($, { value }) =>
      $.evolve({ draft: value.trim() === '' ? '' : value }).run(
        WriteDiffCommentDraft.make({ key: draftKeyOf($.props), value }),
      ),
    ChangedStoredDraft: ($, { value }) => $.evolve({ draft: value }),
    PressedEscape: ($) => $.emit(DiffCommentComposerEvents.RequestedDismiss()),
    PressedSubmitShortcut: submit,
    ClickedSubmit: submit,
    ClickedDiscard: ($) =>
      $.run(ClearDiffCommentDraft.make({ key: draftKeyOf($.props) })).emit(DiffCommentComposerEvents.RequestedDismiss()),
    CompletedSubmitComment: ($, { accepted }) =>
      accepted
        ? $.evolve({ pending: false })
            .run(ClearDiffCommentDraft.make({ key: draftKeyOf($.props) }))
            .emit(DiffCommentComposerEvents.RequestedDismiss())
        : $.evolve({ pending: false }),
  },
  subscriptions: ({ props }) => [
    Subscription.make('stored-draft', [draftKeyOf(props)], ([key]) =>
      draftFieldStream(key).pipe(Stream.map((value) => DiffCommentComposerMessage.ChangedStoredDraft({ value }))),
    ),
  ],
  view: (h, model) => {
    const hasDraft = model.draft.trim() !== ''
    return h.section
      .attr('aria-label', 'Comment editor')
      .class('mx-2 my-2 border border-[var(--terminal-warning)]/60 bg-card p-3')
      .children(
        h.textarea
          .value(model.draft)
          .attr('placeholder', 'Add a comment')
          .class(
            'min-h-20 w-full resize-y border border-input bg-background px-2 py-1.5 text-sm outline-none focus:border-ring',
          )
          .on('input', ({ value }) => DiffCommentComposerMessage.UpdatedDraft({ value }))
          .on(
            'keydown',
            ({ key, meta, ctrl }) =>
              key === 'Enter' && (meta || ctrl) ? DiffCommentComposerMessage.PressedSubmitShortcut() : undefined,
            { preventDefault: true },
          )
          .onMount(ControlDiffCommentTextarea().pipe(Mount.map(() => DiffCommentComposerMessage.PressedEscape()))),
        h.div
          .class('mt-2 flex flex-wrap items-center justify-end gap-2')
          .children(
            hasDraft
              ? h.span.class('mr-auto text-xs italic text-muted-foreground').children('draft saved')
              : h.span.class('mr-auto'),
            Button(h, { type: 'button', variant: 'secondary', size: 'sm' })
              .on('click', DiffCommentComposerMessage.ClickedDiscard())
              .children('Discard ', KeyboardShortcut(h, { size: 'xs' }).children('Escape')),
            Button(h, { type: 'button', size: 'sm' })
              .disabled(model.pending || !hasDraft)
              .on('click', DiffCommentComposerMessage.ClickedSubmit())
              .children(
                `${model.pending ? 'Commenting...' : 'Comment'} `,
                KeyboardShortcut(h, { size: 'xs' }).children('⌘+ENTER'),
              ),
          ),
      )
  },
})

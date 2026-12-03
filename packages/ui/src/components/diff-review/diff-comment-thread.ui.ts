import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { ChevronDown, ChevronRight, Ellipsis } from 'lucide'

import { ThreadDeliveryControl } from '../../artifact-viewer-v2/delivery/ThreadDeliveryControl.ui'
import type { ArtifactDeliveryCapability } from '../../artifact-viewer-v2/delivery/types'
import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { clearDraftField, draftFieldStream, readDraft, writeDraftField } from '../../hooks/use-draft-field.ui'
import type { ProjectedDiffThread } from '../../lib/diff-review/project-diff-comments'
import { draftSessionStorageKeys } from '../../lib/draft-session-storage-keys'
import { cn } from '../../lib/utils'
import { Badge } from '../badge.ui'
import { Button } from '../button.ui'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../dropdown-menu.ui'
import { KeyboardShortcut } from '../keyboard-shortcut.ui'
import { ControlDiffCommentTextarea } from './diff-comment-composer.ui'
import { DiffCommentLeaf } from './diff-comment-leaf.ui'

type ReplyHandler = (input: {
  taskId: string
  rootCommentId: string
  contentText: string
  contentJson: string
}) => Promise<boolean>
type EditHandler = (input: { commentId: string; contentText: string; contentJson: string }) => Promise<boolean>

const DeliveryMode = Schema.Literals(['send', 'send-and-resolve'])
type DeliveryMode = typeof DeliveryMode.Type

const DEFAULT_CAPABILITY: ArtifactDeliveryCapability = { kind: 'send', sessionId: 'diff-comment-thread' }

// `onReply` and `onEdit` answer whether the comment was accepted, which only a callback can say, so they stay props.
// `canCopyLink`, `canDelete`, `canResolve`, `canDeliver` and `canChangeDeliveryMode` stand for React's callbacks being given; the calls arrive as events.
export const DiffCommentThreadProps = Schema.Struct({
  thread: opaque<ProjectedDiffThread>(),
  class: Schema.optional(Schema.String),
  taskId: Schema.optional(Schema.String),
  currentUserId: Schema.optional(Schema.String),
  deliveryMode: Schema.optional(DeliveryMode),
  deliveryCapability: Schema.optional(opaque<ArtifactDeliveryCapability>()),
  canChangeDeliveryMode: Schema.optional(Schema.Boolean),
  onReply: Schema.optional(opaque<ReplyHandler>()),
  onEdit: Schema.optional(opaque<EditHandler>()),
  canDelete: Schema.optional(Schema.Boolean),
  canCopyLink: Schema.optional(Schema.Boolean),
  canResolve: Schema.optional(Schema.Boolean),
  canDeliver: Schema.optional(Schema.Boolean),
  replyRequest: Schema.optional(Schema.Struct({ rootId: Schema.String, requestId: Schema.Number })),
  /** Hide the C hotkey hint where the diff's keyboard navigation does not reach (e.g. the comments panel). */
  showReplyShortcut: Schema.optional(Schema.Boolean),
})
type DiffCommentThreadProps = typeof DiffCommentThreadProps.Type

export const DiffCommentThreadEvents = UiSchema.TaggedEnum({
  RequestedCopyLink: { rootCommentId: Schema.String },
  RequestedDelete: { commentId: Schema.String },
  RequestedResolve: { commentId: Schema.String, isResolved: Schema.Boolean },
  RequestedDeliver: { rootCommentId: Schema.String, mode: DeliveryMode },
  RequestedDeliveryModeChange: { mode: DeliveryMode },
})

const DiffCommentThreadMessage = UiSchema.TaggedEnum({
  RequestedReply: {},
  ToggledResolvedExpanded: {},
  UpdatedReplyDraft: { value: Schema.String },
  ChangedStoredReplyDraft: { value: Schema.String },
  PressedEscape: {},
  PressedSubmitShortcut: {},
  ClickedReply: {},
  ClickedSubmitReply: {},
  ClickedDiscardReply: {},
  CompletedSubmitReply: { accepted: Schema.Boolean },
  ClickedResolve: {},
  PickedResolvedAction: { value: Schema.String },
  ForwardedCopyLink: { rootCommentId: Schema.String },
  ForwardedDelete: { commentId: Schema.String },
  ClickedDeliver: { mode: DeliveryMode },
  ClickedDeliverCopy: {},
  PickedDeliveryMode: { mode: DeliveryMode },
})

const RESOLVED_ACTIONS = { reopen: 'reopen', copyLink: 'copy-link' } as const

const getDiffCommentThreadTargetId = (rootId: string): string => `diff-comment-${rootId}`

const isOutdated = (thread: ProjectedDiffThread): boolean =>
  thread.placement.status === 'outdated-inline' ||
  thread.placement.status === 'outdated-file' ||
  thread.placement.status === 'file-missing'

const draftKeyOf = (props: DiffCommentThreadProps) => draftSessionStorageKeys.diffCommentReply(props.thread.root.id)

const isInteractive = (props: DiffCommentThreadProps): boolean => Boolean(props.taskId && props.onReply)

const contentJson = (text: string): string =>
  JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

const WriteDiffCommentReplyDraft = Command.make(
  'ui/WriteDiffCommentReplyDraft',
  { args: { key: Schema.String, value: Schema.String } },
  ({ key, value }) =>
    Effect.sync(() => {
      writeDraftField(key, value)
      return Component.noop
    }),
)

const ClearDiffCommentReplyDraft = Command.make(
  'ui/ClearDiffCommentReplyDraft',
  { args: { key: Schema.String } },
  ({ key }) =>
    Effect.sync(() => {
      clearDraftField(key)
      return Component.noop
    }),
)

// A rejected promise leaves the reply open, as an answer of `false` does (React left it stuck on "Replying...").
const SubmitDiffCommentReply = Command.make(
  'ui/SubmitDiffCommentReply',
  {
    args: {
      onReply: opaque<ReplyHandler>(),
      taskId: Schema.String,
      rootCommentId: Schema.String,
      contentText: Schema.String,
      contentJson: Schema.String,
    },
  },
  ({ onReply, taskId, rootCommentId, contentText, contentJson }) =>
    Effect.tryPromise(() => onReply({ taskId, rootCommentId, contentText, contentJson })).pipe(
      Effect.match({
        onSuccess: (accepted) => DiffCommentThreadMessage.CompletedSubmitReply({ accepted }),
        onFailure: () => DiffCommentThreadMessage.CompletedSubmitReply({ accepted: false }),
      }),
    ),
)

const DiffCommentThreadDef = Html.component({
  name: 'UiDiffCommentThread',
  props: DiffCommentThreadProps,
  model: Schema.Struct({
    draft: Schema.String,
    resolvedExpanded: Schema.Boolean,
    replying: Schema.Boolean,
    replyPending: Schema.Boolean,
  }),
  message: DiffCommentThreadMessage,
  events: DiffCommentThreadEvents,
  restore: false,
})

const submitReply = DiffCommentThreadDef.update(($) => {
  const text = $.model.draft.trim()
  const { taskId, onReply } = $.props
  if (!taskId || !onReply || !text || $.model.replyPending) {
    return $.model
  }
  return $.evolve({ replyPending: true }).run(
    SubmitDiffCommentReply.make({
      onReply,
      taskId,
      rootCommentId: $.props.thread.root.id,
      contentText: text,
      contentJson: contentJson(text),
    }),
  )
})

// The port of `DiffCommentThread`. Draw it as `DiffCommentThread(h, { key, props: {...}, onEmit: { RequestedCopyLink, RequestedDelete, RequestedResolve, RequestedDeliver, RequestedDeliveryModeChange } })`; give each thread its own `key`.
// Pass `canX: true` where React was given `onX`. `onReply` and `onEdit` stay callbacks (the thread needs their answer). The reply draft lives in sessionStorage under the same key as before.
export const DiffCommentThread = DiffCommentThreadDef.make({
  init: ({ props }) => ({ draft: readDraft(draftKeyOf(props)), resolvedExpanded: false, replying: false, replyPending: false }),
  update: {
    RequestedReply: ($) => $.evolve({ resolvedExpanded: true, replying: true }),
    ToggledResolvedExpanded: ($) => $.evolve({ resolvedExpanded: !$.model.resolvedExpanded }),
    UpdatedReplyDraft: ($, { value }) =>
      $.evolve({ draft: value.trim() === '' ? '' : value }).run(
        WriteDiffCommentReplyDraft.make({ key: draftKeyOf($.props), value }),
      ),
    ChangedStoredReplyDraft: ($, { value }) => $.evolve({ draft: value }),
    PressedEscape: ($) => $.evolve({ replying: false }),
    PressedSubmitShortcut: submitReply,
    ClickedReply: ($) => $.evolve({ replying: true }),
    ClickedSubmitReply: submitReply,
    ClickedDiscardReply: ($) =>
      $.evolve({ replying: false, draft: '' }).run(ClearDiffCommentReplyDraft.make({ key: draftKeyOf($.props) })),
    CompletedSubmitReply: ($, { accepted }) =>
      accepted
        ? $.evolve({ replyPending: false, replying: false, draft: '' }).run(
            ClearDiffCommentReplyDraft.make({ key: draftKeyOf($.props) }),
          )
        : $.evolve({ replyPending: false }),
    ClickedResolve: ($) =>
      $.emit(DiffCommentThreadEvents.RequestedResolve({ commentId: $.props.thread.root.id, isResolved: true })),
    PickedResolvedAction: ($, { value }) => {
      if (value === RESOLVED_ACTIONS.reopen) {
        return $.emit(DiffCommentThreadEvents.RequestedResolve({ commentId: $.props.thread.root.id, isResolved: false }))
      }
      if (value === RESOLVED_ACTIONS.copyLink) {
        return $.emit(DiffCommentThreadEvents.RequestedCopyLink({ rootCommentId: $.props.thread.root.id }))
      }
      return $.model
    },
    ForwardedCopyLink: ($, { rootCommentId }) => $.emit(DiffCommentThreadEvents.RequestedCopyLink({ rootCommentId })),
    ForwardedDelete: ($, { commentId }) => $.emit(DiffCommentThreadEvents.RequestedDelete({ commentId })),
    ClickedDeliver: ($, { mode }) =>
      $.emit(DiffCommentThreadEvents.RequestedDeliver({ rootCommentId: $.props.thread.root.id, mode })),
    ClickedDeliverCopy: ($) =>
      $.emit(
        DiffCommentThreadEvents.RequestedDeliver({
          rootCommentId: $.props.thread.root.id,
          mode: $.props.deliveryMode ?? 'send-and-resolve',
        }),
      ),
    PickedDeliveryMode: ($, { mode }) => $.emit(DiffCommentThreadEvents.RequestedDeliveryModeChange({ mode })),
  },
  subscriptions: ({ props }) => [
    Subscription.make('stored-reply-draft', [draftKeyOf(props)], ([key]) =>
      draftFieldStream(key).pipe(Stream.map((value) => DiffCommentThreadMessage.ChangedStoredReplyDraft({ value }))),
    ),
    // React's effect on `replyRequest`: a request for this thread opens the reply editor.
    ...(props.replyRequest?.rootId === props.thread.root.id && isInteractive(props)
      ? [
          Subscription.make('reply-request', [props.replyRequest.requestId], () =>
            Stream.make(DiffCommentThreadMessage.RequestedReply()),
          ),
        ]
      : []),
  ],
  view: (h, model) => {
    const props = h.props
    const { root, replies } = props.thread
    const outdated = isOutdated(props.thread)
    const interactive = isInteractive(props)
    const showReplyShortcut = props.showReplyShortcut ?? true
    const deliveryMode: DeliveryMode = props.deliveryMode ?? 'send-and-resolve'
    const deliveryCapability = props.deliveryCapability ?? DEFAULT_CAPABILITY
    const hasDraft = model.draft.trim() !== ''
    const canCopyLink = props.canCopyLink === true
    const canResolve = props.canResolve === true

    const leafOf = (comment: typeof root, isRoot: boolean) =>
      DiffCommentLeaf(h, {
        key: `leaf-${comment.id}`,
        props: {
          comment,
          rootCommentId: root.id,
          outdated: isRoot ? outdated : undefined,
          currentUserId: props.currentUserId,
          canCopyLink,
          canDelete: props.canDelete === true,
          onEdit: props.onEdit,
        },
        onEmit: {
          RequestedCopyLink: ({ rootCommentId }) => DiffCommentThreadMessage.ForwardedCopyLink({ rootCommentId }),
          RequestedDelete: ({ commentId }) => DiffCommentThreadMessage.ForwardedDelete({ commentId }),
        },
      })

    const comments = [
      leafOf(root, true),
      ...replies.map((reply) => h.div.key(`reply-${reply.id}`).class('pl-4').children(leafOf(reply, false))),
    ]

    const replyEditor = model.replying
      ? h.div
          .class('px-4 py-3')
          .children(
            h.textarea
              .key(`reply-editor-${props.replyRequest?.requestId ?? 0}`)
              .value(model.draft)
              .attrs({ placeholder: 'Add a reply', 'aria-label': 'Reply to diff comment' })
              .class(
                'min-h-20 w-full resize-y border border-input bg-background px-2 py-1.5 text-sm outline-none focus:border-ring',
              )
              .on('input', ({ value }) => DiffCommentThreadMessage.UpdatedReplyDraft({ value }))
              .on(
                'keydown',
                ({ key, meta, ctrl }) =>
                  key === 'Enter' && (meta || ctrl) ? DiffCommentThreadMessage.PressedSubmitShortcut() : undefined,
                { preventDefault: true },
              )
              .onMount(ControlDiffCommentTextarea().pipe(Mount.map(() => DiffCommentThreadMessage.PressedEscape()))),
            h.div
              .class('mt-2 flex flex-wrap items-center justify-end gap-2')
              .children(
                hasDraft
                  ? h.span.class('mr-auto text-xs italic text-muted-foreground').children('draft saved')
                  : h.span.class('mr-auto'),
                Button(h, { type: 'button', variant: 'secondary', size: 'sm' })
                  .on('click', DiffCommentThreadMessage.ClickedDiscardReply())
                  .children('Discard ', KeyboardShortcut(h, { size: 'xs' }).children('Escape')),
                Button(h, { type: 'button', size: 'sm' })
                  .disabled(model.replyPending || !hasDraft)
                  .on('click', DiffCommentThreadMessage.ClickedSubmitReply())
                  .children(
                    `${model.replyPending ? 'Replying...' : 'Reply'} `,
                    KeyboardShortcut(h, { size: 'xs' }).children('⌘+ENTER'),
                  ),
              ),
          )
      : null

    const canDeliver = !root.is_deleted && !root.is_resolved && props.canDeliver === true
    const deliveryControl = () => {
      if (!canDeliver) {
        return null
      }
      if (deliveryCapability.kind === 'copy') {
        return ThreadDeliveryControl(h, {
          key: 'delivery',
          capability: deliveryCapability,
          mode: deliveryMode,
          onCopy: () => DiffCommentThreadMessage.ClickedDeliverCopy(),
          class: 'ml-auto',
          compact: true,
        })
      }
      return ThreadDeliveryControl(h, {
        key: 'delivery',
        capability: deliveryCapability,
        mode: deliveryMode,
        onModeChange: props.canChangeDeliveryMode ? (mode) => DiffCommentThreadMessage.PickedDeliveryMode({ mode }) : undefined,
        onDeliver: (mode) => DiffCommentThreadMessage.ClickedDeliver({ mode }),
        class: 'ml-auto',
        compact: true,
      })
    }

    const actions =
      interactive || (!root.is_resolved && canResolve) || canDeliver
        ? h.div
            .class('flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-xs')
            .children(
              interactive
                ? Button(h, { type: 'button', variant: 'secondary', size: 'xs' })
                    .attr('aria-keyshortcuts', showReplyShortcut ? 'c' : undefined)
                    .on('click', DiffCommentThreadMessage.ClickedReply())
                    .children(
                      'Reply ',
                      showReplyShortcut
                        ? h.span.attr('aria-hidden', 'true').children(KeyboardShortcut(h, { size: 'xs' }).children('C'))
                        : null,
                    )
                : null,
              !root.is_resolved && canResolve
                ? h.button
                    .attr('type', 'button')
                    .class('whitespace-nowrap text-muted-foreground hover:text-foreground')
                    .on('click', DiffCommentThreadMessage.ClickedResolve())
                    .children('Resolve')
                : null,
              deliveryControl(),
            )
        : null

    if (root.is_resolved) {
      const headerRow = h.div.class('flex min-w-0 items-center gap-2 px-4 py-2.5')
      const toggle = Button(h, { type: 'button', variant: 'ghost', size: 'icon', class: 'size-6 shrink-0' })
        .attrs({
          'aria-label': model.resolvedExpanded ? 'Collapse resolved thread' : 'Expand resolved thread',
          'aria-expanded': String(model.resolvedExpanded),
        })
        .on('click', DiffCommentThreadMessage.ToggledResolvedExpanded())
        .children(
          model.resolvedExpanded
            ? Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3.5' })
            : Icon(h, 'ChevronRight', ChevronRight, { class: 'size-3.5' }),
        )
      const title = h.div
        .class('flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1')
        .children(
          h.span.class('min-w-[5ch] max-w-full truncate font-medium text-foreground').children('Resolved thread'),
          h.span
            .class('flex items-center gap-2')
            .children(
              h.span.class('whitespace-nowrap').children(`${replies.length + 1} comments`),
              outdated
                ? Badge(h, {
                    variant: 'outline',
                    class:
                      'shrink-0 border-[var(--terminal-warning)]/50 text-[10px] uppercase text-[var(--terminal-warning)]',
                  }).children('Outdated')
                : null,
            ),
        )
      const header =
        props.canResolve || canCopyLink
          ? DropdownMenu(h, {
              key: 'resolved-actions',
              props: {
                items: [
                  ...(props.canResolve ? [{ value: RESOLVED_ACTIONS.reopen, label: 'Reopen thread' }] : []),
                  ...(canCopyLink ? [{ value: RESOLVED_ACTIONS.copyLink, label: 'Copy link' }] : []),
                ],
                align: 'end',
              },
              onEmit: {
                RequestedOpen: () => undefined,
                RequestedClose: () => undefined,
                Picked: ({ value }) => DiffCommentThreadMessage.PickedResolvedAction({ value }),
              },
              view: (menu) =>
                headerRow.children(
                  toggle,
                  title,
                  DropdownMenuContent(h, menu, {
                    children: [
                      props.canResolve
                        ? DropdownMenuItem(h, menu, { value: RESOLVED_ACTIONS.reopen, children: ['Reopen thread'] })
                        : null,
                      canCopyLink
                        ? DropdownMenuItem(h, menu, { value: RESOLVED_ACTIONS.copyLink, children: ['Copy link'] })
                        : null,
                    ],
                  }),
                  DropdownMenuTrigger(
                    menu,
                    Button(h, { type: 'button', variant: 'ghost', size: 'icon', class: 'ml-auto size-6 shrink-0' }).attr(
                      'aria-label',
                      'Open resolved comment actions',
                    ),
                  ).children(Icon(h, 'Ellipsis', Ellipsis, { class: 'size-3.5' })),
                ),
            })
          : headerRow.children(toggle, title)

      return h.article
        .attrs({
          id: getDiffCommentThreadTargetId(root.id),
          'data-diff-comment-root-id': root.id,
          tabindex: '-1',
        })
        .class(
          cn(
            '@container mx-4 my-3 divide-y divide-border overflow-hidden rounded-md border border-border bg-card text-xs text-muted-foreground',
            props.class,
          ),
        )
        .children(header, ...(model.resolvedExpanded ? [...comments, actions, replyEditor] : []))
    }

    return h.article
      .attrs({
        id: getDiffCommentThreadTargetId(root.id),
        'data-diff-comment-root-id': root.id,
        tabindex: '-1',
      })
      .class(
        cn(
          '@container mx-4 my-4 divide-y divide-border overflow-hidden rounded-md border border-border bg-card focus-visible:rounded-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          props.class,
        ),
      )
      .children(...comments, actions, replyEditor)
  },
})

// What a parent that draws threads passes where React spread `DiffCommentThreadInteractionProps`: `onX` callbacks that answered with a boolean stay callbacks, the others become message makers.
export interface DiffCommentThreadInteractions<Msg> {
  readonly taskId?: string | undefined
  readonly currentUserId?: string | undefined
  readonly deliveryMode?: DeliveryMode | undefined
  readonly deliveryCapability?: ArtifactDeliveryCapability | undefined
  readonly onReply?: ReplyHandler | undefined
  readonly onEdit?: EditHandler | undefined
  readonly replyRequest?: { readonly rootId: string; readonly requestId: number } | undefined
  readonly showReplyShortcut?: boolean | undefined
  readonly onDelete?: ((input: { commentId: string }) => Msg) | undefined
  readonly onCopyLink?: ((input: { rootCommentId: string }) => Msg) | undefined
  readonly onResolve?: ((input: { commentId: string; isResolved: boolean }) => Msg) | undefined
  readonly onDeliver?: ((input: { rootCommentId: string; mode: DeliveryMode }) => Msg) | undefined
  readonly onDeliveryModeChange?: ((mode: DeliveryMode) => Msg) | undefined
}

// `DiffCommentThreadWith(h, { key: thread.root.id, thread, class?, interactions })`: the thread of React's `<DiffCommentThread thread {...interactions} />`.
export const DiffCommentThreadWith = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key: string
    readonly thread: ProjectedDiffThread
    readonly class?: string | undefined
    readonly interactions: DiffCommentThreadInteractions<Msg>
  },
) => {
  const { interactions } = input
  return DiffCommentThread(h, {
    key: input.key,
    props: {
      thread: input.thread,
      class: input.class,
      taskId: interactions.taskId,
      currentUserId: interactions.currentUserId,
      deliveryMode: interactions.deliveryMode,
      deliveryCapability: interactions.deliveryCapability,
      canChangeDeliveryMode: interactions.onDeliveryModeChange !== undefined,
      onReply: interactions.onReply,
      onEdit: interactions.onEdit,
      canDelete: interactions.onDelete !== undefined,
      canCopyLink: interactions.onCopyLink !== undefined,
      canResolve: interactions.onResolve !== undefined,
      canDeliver: interactions.onDeliver !== undefined,
      replyRequest: interactions.replyRequest,
      showReplyShortcut: interactions.showReplyShortcut,
    },
    onEmit: {
      RequestedCopyLink: ({ rootCommentId }) => interactions.onCopyLink?.({ rootCommentId }),
      RequestedDelete: ({ commentId }) => interactions.onDelete?.({ commentId }),
      RequestedResolve: ({ commentId, isResolved }) => interactions.onResolve?.({ commentId, isResolved }),
      RequestedDeliver: ({ rootCommentId, mode }) => interactions.onDeliver?.({ rootCommentId, mode }),
      RequestedDeliveryModeChange: ({ mode }) => interactions.onDeliveryModeChange?.(mode),
    },
  })
}

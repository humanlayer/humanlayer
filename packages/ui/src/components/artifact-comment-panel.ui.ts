import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { TriangleAlert, ChevronRight } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'
import { computeThreadGroupHeight, reverseClampToContainer } from '../lib/comment-layout'
import { cn } from '../lib/utils'

export type CommentThreadGroup = { root: ArtifactComment; replies: ArtifactComment[] }

export const NEW_COMMENT_KEY = '__new_comment_form__'

/** Estimated height per thread for push-down calculations (refined by actual measurement) */
const THREAD_HEIGHT_ESTIMATE = 120
const GAP = 8
const TOGGLE_BUTTON_HEIGHT = 40
const NEW_COMMENT_FORM_HEIGHT = 160

export type CommentPanelFocusOptions = {
  scroll?: boolean
  highlight?: boolean
  focusEditor?: boolean
}

// The port of `useCommentThreads` without the memo: categorizes comments into inline, general and resolved threads.
export function commentThreads(comments: ReadonlyArray<ArtifactComment>, computedLineNumbers?: ReadonlyMap<string, number>) {
  const active = comments.filter((c) => !c.is_deleted)
  const roots = active.filter((c) => !c.reply_to_comment_id)
  const repliesByParent = new Map<string, ArtifactComment[]>()

  for (const c of active) {
    if (c.reply_to_comment_id) {
      const list = repliesByParent.get(c.reply_to_comment_id) ?? []
      list.push(c)
      repliesByParent.set(c.reply_to_comment_id, list)
    }
  }

  const inlineComments = new Map<number, Array<CommentThreadGroup>>()
  const generalThreads: Array<CommentThreadGroup> = []

  for (const root of roots) {
    const replies = (repliesByParent.get(root.id) ?? []).sort((a, b) => Number(a.created_at) - Number(b.created_at))
    const thread = { root, replies }
    const effectiveLineNumber = computedLineNumbers?.get(root.id)
    const isInline = effectiveLineNumber != null && root.commented_upon_block_text != null

    if (effectiveLineNumber != null && isInline) {
      const lineThreads = inlineComments.get(effectiveLineNumber) ?? []
      lineThreads.push(thread)
      inlineComments.set(effectiveLineNumber, lineThreads)
    } else {
      generalThreads.push(thread)
    }
  }

  for (const [, threads] of inlineComments) {
    threads.sort((a, b) => Number(a.root.created_at) - Number(b.root.created_at))
  }

  const inlineThreadsFlat: Array<CommentThreadGroup> = []
  for (const [, threads] of [...inlineComments.entries()].sort(([a], [b]) => a - b)) {
    inlineThreadsFlat.push(...threads)
  }

  return { inlineComments, inlineThreadsFlat, generalThreads }
}

// What the React panel's imperative handle did (`focusThread`, `focusCommentById`, `clearFocus`) is a request in props: a new `nonce` repeats it, and the panel ignores the one it mounts with.
export const CommentPanelFocusRequest = Schema.Struct({
  nonce: Schema.Number,
  target: UiSchema.TaggedEnum({
    Thread: { lineNumber: Schema.Number },
    Comment: { commentId: Schema.String },
    Clear: {},
  }),
  options: Schema.optional(
    Schema.Struct({
      scroll: Schema.optional(Schema.Boolean),
      highlight: Schema.optional(Schema.Boolean),
      focusEditor: Schema.optional(Schema.Boolean),
    }),
  ),
})
export type CommentPanelFocusRequest = typeof CommentPanelFocusRequest.Type

export const ArtifactCommentPanelProps = Schema.Struct({
  comments: opaque<ReadonlyArray<ArtifactComment>>(),
  /** lineNumber -> Y offset (px) from measured DOM positions */
  linePositions: opaque<ReadonlyMap<number, number>>(),
  /** commentId -> computed line number for comments without stored line number */
  computedLineNumbers: Schema.optional(opaque<ReadonlyMap<string, number>>()),
  /** Y offset (px) for the new comment form, computed from selection position */
  newCommentY: Schema.optional(Schema.Number),
  /** Visible height of the comment panel container (px), for viewport clamping */
  containerHeight: Schema.optional(Schema.Number),
  /** Comment IDs to visually highlight (e.g., when hovering over their block in the document) */
  highlightedCommentIds: Schema.optional(Schema.Array(Schema.String)),
  focusRequest: Schema.optional(CommentPanelFocusRequest),
})

const ResolvedFocusRequest = Schema.Struct({
  nonce: Schema.Number,
  clear: Schema.Boolean,
  rootId: Schema.NullOr(Schema.String),
  scroll: Schema.Boolean,
  highlight: Schema.Boolean,
  focusEditor: Schema.Boolean,
})

const PanelMessage = UiSchema.TaggedEnum({
  MeasuredThreads: { heights: Schema.Record(Schema.String, Schema.Number) },
  ToggledOutdatedThreads: {},
  FocusedThread: { id: Schema.String },
  LeftThread: { id: Schema.String },
  RequestedClearFocus: {},
})

type PanelSignal =
  | { readonly kind: 'Measured'; readonly heights: Record<string, number> }
  | { readonly kind: 'FocusedThread'; readonly id: string }
  | { readonly kind: 'LeftThread'; readonly id: string }
  | { readonly kind: 'ClearFocus' }

const toPanelMessage = (signal: PanelSignal) => {
  switch (signal.kind) {
    case 'Measured':
      return PanelMessage.MeasuredThreads({ heights: signal.heights })
    case 'FocusedThread':
      return PanelMessage.FocusedThread({ id: signal.id })
    case 'LeftThread':
      return PanelMessage.LeftThread({ id: signal.id })
    case 'ClearFocus':
      return PanelMessage.RequestedClearFocus()
  }
}

const threadElementsOf = (node: HTMLElement) => Array.from(node.querySelectorAll<HTMLElement>('[data-thread-id]'))

const heightsOf = (elements: ReadonlyArray<HTMLElement>) => {
  const heights: Record<string, number> = {}
  for (const el of elements) {
    const id = el.dataset.threadId
    if (id) {
      heights[id] = el.offsetHeight
    }
  }
  return heights
}

const sameHeights = (a: Record<string, number>, b: Record<string, number>) => {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key])
}

// One mount does all the panel needs from its DOM (an element takes one): the thread heights, focus tracking, a click outside the threads, Escape while a thread is focused, and focus requests.
export const TrackCommentPanel = Mount.makeStream(
  'TrackCommentPanel',
  { args: { escapeEnabled: Schema.Boolean, request: Schema.NullOr(ResolvedFocusRequest) } },
  (node: HTMLElement, _args, changes) =>
    Stream.callback<PanelSignal>(
      Effect.fnUntraced(function* (queue) {
        const offer = (signal: PanelSignal) => {
          Queue.offerUnsafe(queue, signal)
        }
        const observed = new Set<HTMLElement>()
        let lastHeights: Record<string, number> = {}
        let escapeEnabled = false

        const reportHeights = (heights: Record<string, number>) => {
          const next = { ...lastHeights, ...heights }
          if (!sameHeights(next, lastHeights)) {
            lastHeights = next
            offer({ kind: 'Measured', heights })
          }
        }

        const resizeObserver = yield* Effect.acquireRelease(
          Effect.sync(
            () =>
              new ResizeObserver((entries) => {
                const heights: Record<string, number> = {}
                for (const entry of entries) {
                  // SAFETY: only `[data-thread-id]` elements of the panel are observed, and those are HTMLElements.
                  const el = entry.target as HTMLElement
                  const id = el.dataset.threadId
                  if (id) {
                    heights[id] = el.offsetHeight
                  }
                }
                reportHeights(heights)
              }),
          ),
          (observer) => Effect.sync(() => observer.disconnect()),
        )

        const scan = () => {
          const elements = threadElementsOf(node)
          for (const el of observed) {
            if (!elements.includes(el)) {
              resizeObserver.unobserve(el)
              observed.delete(el)
            }
          }
          for (const el of elements) {
            if (!observed.has(el)) {
              observed.add(el)
              resizeObserver.observe(el)
            }
          }
          reportHeights(heightsOf(elements))
        }

        const mutationObserver = yield* Effect.acquireRelease(
          Effect.sync(() => new MutationObserver(scan)),
          (observer) => Effect.sync(() => observer.disconnect()),
        )
        mutationObserver.observe(node, { childList: true, subtree: true })
        scan()

        const threadIdOf = (target: EventTarget | null) =>
          target instanceof Element ? (target.closest<HTMLElement>('[data-thread-id]')?.dataset.threadId ?? null) : null

        const onFocusIn = (event: FocusEvent) => {
          const id = threadIdOf(event.target)
          if (id !== null) {
            offer({ kind: 'FocusedThread', id })
          }
        }
        const onFocusOut = (event: FocusEvent) => {
          const id = threadIdOf(event.target)
          if (id === null) {
            return
          }
          const threadEl = threadElementsOf(node).find((el) => el.dataset.threadId === id)
          if (event.relatedTarget instanceof Node && threadEl?.contains(event.relatedTarget)) {
            return
          }
          offer({ kind: 'LeftThread', id })
        }
        const onClick = (event: MouseEvent) => {
          if (!(event.target instanceof Element) || !event.target.closest('[data-thread-id]')) {
            offer({ kind: 'ClearFocus' })
          }
        }
        const onKeyDown = (event: KeyboardEvent) => {
          if (!escapeEnabled || event.key !== 'Escape' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
            return
          }
          event.preventDefault()
          event.stopPropagation()
          event.stopImmediatePropagation()
          offer({ kind: 'ClearFocus' })
        }

        yield* Effect.acquireRelease(
          Effect.sync(() => {
            node.addEventListener('focusin', onFocusIn)
            node.addEventListener('focusout', onFocusOut)
            node.addEventListener('click', onClick)
            document.addEventListener('keydown', onKeyDown, { capture: true })
          }),
          () =>
            Effect.sync(() => {
              node.removeEventListener('focusin', onFocusIn)
              node.removeEventListener('focusout', onFocusOut)
              node.removeEventListener('click', onClick)
              document.removeEventListener('keydown', onKeyDown, { capture: true })
            }),
        )

        const handleRequest = (request: typeof ResolvedFocusRequest.Type) => {
          if (request.clear) {
            offer({ kind: 'ClearFocus' })
            return
          }
          const threadEl = threadElementsOf(node).find((el) => el.dataset.threadId === request.rootId)
          if (request.rootId === null || !threadEl) {
            return
          }
          if (request.scroll) {
            threadEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
          }
          if (request.highlight) {
            offer({ kind: 'FocusedThread', id: request.rootId })
          }
          if (request.focusEditor) {
            threadEl.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: !request.scroll })
          }
        }

        // `changes` starts with the current args: the request the panel mounted with is not repeated.
        let handledNonce: number | null | undefined
        yield* Stream.runForEach(changes, (args) =>
          Effect.sync(() => {
            escapeEnabled = args.escapeEnabled
            const request = args.request
            if (handledNonce === undefined) {
              handledNonce = request?.nonce ?? null
              return
            }
            if (request !== null && request.nonce !== handledNonce) {
              handledNonce = request.nonce
              handleRequest(request)
            }
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

export type PositionedThreads = {
  readonly lineNumber: number
  readonly threads: CommentThreadGroup[]
  readonly top: number
  readonly isOutdated?: boolean | undefined
}

export type CommentPanelLayout = {
  readonly items: PositionedThreads[]
  readonly maxBottom: number
  readonly newCommentFormTop: number | undefined
  readonly toggleButtonTop: number | undefined
  readonly outdatedThreads: CommentThreadGroup[]
  readonly showForm: boolean
}

type LayoutItem =
  | { kind: 'threads'; lineNumber: number; threads: CommentThreadGroup[]; anchorY: number; isOutdated?: boolean }
  | { kind: 'newForm'; anchorY: number }
  | { kind: 'outdatedToggle'; anchorY: number }

export interface ArtifactCommentPanelParts {
  readonly root: View.Part<'div', []>
  readonly toggle: View.Part<'button', []>
  readonly outdatedExpanded: boolean
  readonly focusedThreadId: string | null
  readonly measuredHeights: ReadonlyMap<string, number>
  readonly highlightedCommentIds: ReadonlyArray<string> | undefined
  readonly layout: (childKeys: ReadonlySet<string>) => CommentPanelLayout
}

// Inline comment panel: positions inline threads alongside their content lines using absolute positioning and push-down stacking. The owner holds the panel's state (the Radix-free equivalent of the React component's own); draw it with `ArtifactCommentPanelView`:
// `ArtifactCommentPanel(h, { props, view: (artifactCommentPanel) => ArtifactCommentPanelView(h, artifactCommentPanel, { children }) })`.
export const ArtifactCommentPanel = Html.component({
  name: 'UiArtifactCommentPanel',
  props: ArtifactCommentPanelProps,
  model: Schema.Struct({
    outdatedExpanded: Schema.Boolean,
    focusedThreadId: Schema.NullOr(Schema.String),
    measuredHeights: Schema.Record(Schema.String, Schema.Number),
  }),
  message: PanelMessage,
}).make({
  init: () => ({ outdatedExpanded: false, focusedThreadId: null, measuredHeights: {} }),
  update: {
    MeasuredThreads: ($, { heights }) => {
      const next = { ...$.model.measuredHeights, ...heights }
      return sameHeights(next, $.model.measuredHeights) ? $.model : $.evolve({ measuredHeights: next })
    },
    ToggledOutdatedThreads: ($) => $.evolve({ outdatedExpanded: !$.model.outdatedExpanded }),
    FocusedThread: ($, { id }) => ($.model.focusedThreadId === id ? $.model : $.evolve({ focusedThreadId: id })),
    LeftThread: ($, { id }) => ($.model.focusedThreadId === id ? $.evolve({ focusedThreadId: null }) : $.model),
    RequestedClearFocus: ($) => ($.model.focusedThreadId === null ? $.model : $.evolve({ focusedThreadId: null })),
  },
  parts: (p, model) => {
    const { comments, linePositions, computedLineNumbers, newCommentY, containerHeight, focusRequest } = p.props
    const { inlineComments, inlineThreadsFlat, generalThreads } = commentThreads(comments, computedLineNumbers)
    const allThreads = [...inlineThreadsFlat, ...generalThreads]
    const measuredHeights = new Map(Object.entries(model.measuredHeights))

    const resolveRootThreadId = (commentId: string): string | null => {
      const directThread = allThreads.find((thread) => thread.root.id === commentId)
      if (directThread) {
        return directThread.root.id
      }
      const replyThread = allThreads.find((thread) => thread.replies.some((reply) => reply.id === commentId))
      return replyThread?.root.id ?? null
    }

    const resolveRequest = (request: CommentPanelFocusRequest): typeof ResolvedFocusRequest.Type => {
      const target = request.target
      const rootId =
        target._tag === 'Thread'
          ? (inlineComments.get(target.lineNumber)?.[0]?.root.id ?? null)
          : target._tag === 'Comment'
            ? resolveRootThreadId(target.commentId)
            : null
      return {
        nonce: request.nonce,
        clear: target._tag === 'Clear',
        rootId,
        scroll: request.options?.scroll !== false,
        highlight: request.options?.highlight !== false,
        focusEditor: request.options?.focusEditor !== false,
      }
    }

    const layout = (childKeys: ReadonlySet<string>): CommentPanelLayout => {
      // Outdated comments had a block anchor but no longer matched.
      const outdatedThreads = generalThreads.filter(
        (t) => t.root.commented_upon_block_text != null && childKeys.has(t.root.id),
      )
      const showNewForm = newCommentY != null && childKeys.has(NEW_COMMENT_KEY)
      const entries = [...inlineComments.entries()]
        .map(([lineNumber, threads]) => [lineNumber, threads.filter((thread) => childKeys.has(thread.root.id))] as const)
        .filter(([, threads]) => threads.length > 0)
        .sort(([a], [b]) => a - b)

      const layoutItems: LayoutItem[] = []

      if (outdatedThreads.length > 0) {
        layoutItems.push({ kind: 'outdatedToggle', anchorY: 0 })
      }

      if (model.outdatedExpanded) {
        for (const thread of outdatedThreads) {
          layoutItems.push({ kind: 'threads', lineNumber: -1, threads: [thread], anchorY: 0, isOutdated: true })
        }
      }

      for (const [lineNumber, threads] of entries) {
        layoutItems.push({ kind: 'threads', lineNumber, threads, anchorY: linePositions.get(lineNumber) ?? 0 })
      }

      if (showNewForm) {
        layoutItems.push({ kind: 'newForm', anchorY: newCommentY })
      }

      layoutItems.sort((a, b) => a.anchorY - b.anchorY)

      const items: PositionedThreads[] = []
      let formTop: number | undefined
      let buttonTop: number | undefined
      let previousBottom = 0

      for (const item of layoutItems) {
        const top = Math.max(item.anchorY, previousBottom + GAP)

        if (item.kind === 'outdatedToggle') {
          buttonTop = top
          previousBottom = top + TOGGLE_BUTTON_HEIGHT
        } else if (item.kind === 'threads') {
          items.push({ lineNumber: item.lineNumber, threads: item.threads, top, isOutdated: item.isOutdated })
          previousBottom = top + computeThreadGroupHeight(item.threads, measuredHeights, GAP, THREAD_HEIGHT_ESTIMATE)
        } else {
          formTop = top
          previousBottom = top + (measuredHeights.get(NEW_COMMENT_KEY) ?? NEW_COMMENT_FORM_HEIGHT)
        }
      }

      if (containerHeight) {
        reverseClampToContainer(items, containerHeight, measuredHeights, GAP, THREAD_HEIGHT_ESTIMATE)
      }

      return {
        items,
        maxBottom: previousBottom,
        newCommentFormTop: formTop,
        toggleButtonTop: buttonTop,
        outdatedThreads,
        showForm: childKeys.has(NEW_COMMENT_KEY) && newCommentY != null,
      }
    }

    const mountArgs = {
      escapeEnabled: model.focusedThreadId !== null && model.focusedThreadId !== '',
      request: focusRequest === undefined ? null : resolveRequest(focusRequest),
    }

    return {
      outdatedExpanded: model.outdatedExpanded,
      focusedThreadId: model.focusedThreadId,
      measuredHeights,
      highlightedCommentIds: p.props.highlightedCommentIds,
      layout,
      root: p.part('div', (b) => b.onMount(TrackCommentPanel(mountArgs).pipe(Mount.map(toPanelMessage)))),
      toggle: p.part('button', (b) => b.on('click', PanelMessage.ToggledOutdatedThreads())),
    }
  },
})

const focusRing = 'outline outline-2 outline-accent'

// The panel's markup. `children` holds one keyed child per thread (the root comment's id), plus an optional child keyed `NEW_COMMENT_KEY`.
export const ArtifactCommentPanelView = <Msg, C extends View.Children<Msg>>(
  h: Html.H<Msg>,
  panel: ArtifactCommentPanelParts,
  input: { readonly children: ReadonlyMap<string, C> },
) => {
  const { items, maxBottom, newCommentFormTop, toggleButtonTop, outdatedThreads, showForm } = panel.layout(
    new Set(input.children.keys()),
  )
  const newCommentChild = input.children.get(NEW_COMMENT_KEY)
  const hasHoverHighlight = (panel.highlightedCommentIds?.length ?? 0) > 0

  return panel.root(h.div.class('relative')).children(
    outdatedThreads.length > 0 &&
      toggleButtonTop != null &&
      h.div
        .key('outdated-toggle')
        .class('absolute left-0 right-0 pl-1 pr-2 z-10')
        .style({ top: `${toggleButtonTop}px` })
        .children(
          panel
            .toggle(
              h.button
                .attr('type', 'button')
                .class(
                  'flex w-full items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground hover:bg-muted/80 transition-colors cursor-pointer',
                ),
            )
            .children(
              Icon(h, 'TriangleAlert', TriangleAlert, { class: 'h-4 w-4 shrink-0 text-[var(--terminal-warning)]' }),
              h.span
                .class('flex-1 text-left')
                .children(`${outdatedThreads.length} outdated comment${outdatedThreads.length !== 1 ? 's' : ''}`),
              Icon(h, 'ChevronRight', ChevronRight, {
                class: cn(
                  'h-4 w-4 shrink-0 transition-transform duration-200',
                  panel.outdatedExpanded && 'rotate-90',
                ),
              }),
            ),
        ),
    items.map(({ lineNumber, threads, top, isOutdated }) =>
      h.div
        .key(isOutdated ? `outdated-${threads[0]?.root.id}` : String(lineNumber))
        .class('absolute left-0 right-0 pl-1 pr-2')
        .style({ top: `${top}px` })
        .children(
          h.div.class('space-y-2').children(
            threads.map(({ root }) => {
              const child = input.children.get(root.id)
              if (!child) {
                return null
              }

              const isHighlighted = panel.highlightedCommentIds?.includes(root.id) ?? false
              const isFocused = panel.focusedThreadId === root.id
              const showAccentRing = isHighlighted || (!hasHoverHighlight && isFocused)

              return h.div
                .key(root.id)
                .attrs({ 'data-thread-id': root.id, 'data-outdated': isOutdated ? 'true' : undefined })
                .class(
                  cn(
                    'focus-within:z-10 focus-within:relative transition-colors duration-200',
                    showAccentRing && focusRing,
                  ),
                )
                .children(child)
            }),
          ),
        ),
    ),
    showForm &&
      newCommentFormTop != null &&
      h.div
        .key('new-comment')
        .attrs({ 'data-thread-id': NEW_COMMENT_KEY })
        .class('absolute left-0 right-0 pl-1 pr-2 z-10')
        .style({ top: `${newCommentFormTop}px` })
        .children(
          h.div
            .class(cn(panel.focusedThreadId === NEW_COMMENT_KEY && focusRing))
            .children(newCommentChild),
        ),
    // Spacer to ensure container height covers all positioned content
    h.div
      .key('spacer')
      .style({
        height: `${Math.max(
          maxBottom,
          (newCommentFormTop ?? 0) + (showForm ? (panel.measuredHeights.get(NEW_COMMENT_KEY) ?? 200) + 40 : 0),
        )}px`,
      }),
  )
}

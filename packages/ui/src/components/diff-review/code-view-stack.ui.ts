import { Command, Mount, Subscription, UiSchema } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import {
  areOptionsEqual,
  CodeView,
  type CodeViewItem,
  type CodeViewOptions,
  type CodeViewRenderedItem,
  type CodeViewScrollTarget,
  type CodeViewSlotSnapshot,
  CUSTOM_HEADER_SLOT_ID,
  getLineAnnotationName,
  isDiffAnnotation,
  type SelectedLineRange,
} from '@pierre/diffs'
import type { WorkerPoolManager } from '@pierre/diffs/worker'
import { Effect, Exit, Fiber, Queue, Schema, Scope, Stream } from 'effect'
import { ChevronDown, ChevronRight } from 'lucide'

import type { ArtifactDeliveryCapability } from '../../artifact-viewer-v2/delivery/types'
import { bridgeStream, hasBridge, readBridge } from '../../effect-ui/bridge'
import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { ThemeBridge } from '../../effect-ui/theme-bridge'
import {
  buildCodeViewModel,
  createCodeViewItemVersionState,
  type DiffReviewCodeViewItem,
  type DiffReviewCommentPlacement,
  getComparisonDiff,
  getDiffLineCounts,
  type DiffReviewComparison,
} from '../../lib/diff-review/build-code-view-items'
import type { DiffNavigationTarget } from '../../lib/diff-review/build-diff-navigation-index'
import { selectedLineRangeToAnchorPoints } from '../../lib/diff-review/diff-comment-anchor'
import { buildDiffCommentSelectedDiff } from '../../lib/diff-review/diff-comment-excerpt'
import type { DiffKeyboardRange } from '../../lib/diff-review/diff-keyboard-range'
import {
  type DiffReviewAnnotationMetadata,
  findFirstOverlappingDiffThread,
  type ProjectedDiffComments,
} from '../../lib/diff-review/project-diff-comments'
import { canSpanSplitRow } from '../../lib/diff-review/split-annotation-rows'
import { taskDiffDisplayPath } from '../../lib/diff-review/task-diff-display-path'
import { themeToShiki } from '../../lib/shiki-theme-mapping'
import { cn } from '../../lib/utils'
import { Button } from '../button.ui'
import { diffLayoutUnsafeCSS, diffThemeStyleOverrides } from '../conversation-stream/diff-style-overrides'
import type { DiffCommentComposerSubmission } from './diff-comment-composer.ui'
import { DiffCommentComposer } from './diff-comment-composer.ui'
import { DiffCommentFileSection } from './diff-comment-file-section.ui'
import { type DiffCommentThreadInteractions, DiffCommentThreadWith } from './diff-comment-thread.ui'
import { DiffFileHeader } from './diff-file-header.ui'
import { DiffLoadingSkeleton } from './diff-loading-skeleton.ui'
import { DiffHotkeyFooter } from './DiffHotkeyFooter.ui'

export const KEYBOARD_FOCUS_SCROLL_INSET_RATIO = 0.22

// Pierre compares options key-by-key with `!==` and force-rerenders every
// visible file when a key fails, so values passed into `options` must keep a
// stable identity across renders that do not change them.
// paddingTop offsets the sticky-header container, leaving a persistent gap
// between the header bar above the stack and the first file block.
export const CODE_VIEW_LAYOUT = { paddingTop: 12, paddingBottom: 0, gap: 16 }

// Pierre measures wrapped lines and annotations, but not custom header, padding,
// or border heights. Keep those fixed sizes in sync with the shadow-root CSS or
// its sticky virtual stack can extend past the maximum scroll position.
export const CODE_VIEW_ITEM_METRICS = {
  lineHeight: 22,
  diffHeaderHeight: 41, // 40px toolbar (including its bottom border) + 1px top border
  // Pierre includes paddingTop even when collapsed. Keep the first code row
  // flush with the toolbar; all body-only padding belongs at the bottom.
  paddingTop: 0,
  paddingBottom: 9, // 8px code inset + 1px bottom border
}

// Restyles every review file block without touching the conversation-stream diff
// viewer. Files render as flat sibling pairs in one shadow root — a sticky
// [data-diffs-header] followed by its [data-diff] code — so borders go on that
// pair (joined into one box) rather than :host, which would wrap the whole
// stack. Also taller lines, restored code padding, and upright (non-italic) type.
export const REVIEW_STACK_UNSAFE_CSS = `${diffLayoutUnsafeCSS}
	:host {
		--diffs-line-height: ${CODE_VIEW_ITEM_METRICS.lineHeight}px;
		--diffs-bg: var(--terminal-bg);
		--diffs-dark-bg: var(--terminal-bg);
		--diffs-light-bg: var(--terminal-bg);
	}
	[data-diffs-header] {
		block-size: ${CODE_VIEW_ITEM_METRICS.diffHeaderHeight}px;
		padding: 0;
		border: 1px solid var(--terminal-border);
		border-bottom: 0;
		inline-size: 100%;
		min-inline-size: 0;
		max-inline-size: 100%;
		overflow: hidden;
	}
	[data-diff],
	[data-file] {
		border: 1px solid var(--terminal-border);
		border-top: 0;
		inline-size: 100%;
		min-inline-size: 0;
		max-inline-size: 100%;
	}
	[data-code] {
		min-inline-size: 0;
		max-inline-size: 100%;
		padding-top: 0 !important;
		padding-bottom: ${CODE_VIEW_ITEM_METRICS.paddingBottom - 1}px !important;
	}
	/* The "N unmodified lines" hunk separator paints its own lighter band; flatten
	 * it to the code surface so the block reads as one color. */
	[data-separator],
	[data-separator-content],
	[data-separator-wrapper] {
		background: var(--terminal-bg) !important;
	}
	/* Bundled Shiki themes italicize scopes like parameters and members via
	 * inline token styles; upright type scans better in a review surface. */
	[data-code] span {
		font-style: normal !important;
	}
	/* Split view puts each side in its own column, so an annotation gets half the
	 * diff. renderAnnotation widens comment cards into the other column by 50cqi of
	 * this container (one code column plus one gutter, taking both gutters as equal). */
	[data-diff-type='split'][data-overflow='wrap'] {
		container-type: inline-size;
	}
	/* Rows holding a card sit above the other column's gutter (z-index 3), which the
	 * widened card covers. Empty partner rows have no slot. */
	[data-diff-type='split'][data-overflow='wrap'] [data-line-annotation]:has(slot) {
		z-index: 4;
	}
`

export interface DiffPointerTargetOptions {
  immediate?: boolean
  extendRange?: boolean
}

export type DiffSelectedLineRange = SelectedLineRange

export interface CodeViewStackFile {
  id: string
  repoId: string
  repoDisplayName?: string
  path: string
  /** Task-start path of a detected rename; with `repoId` it keys review marks. */
  prevPath?: string
  changeType: 'modified' | 'added' | 'deleted' | 'renamed'
  additions: number
  deletions: number
  binary: boolean
  generated: boolean
  /** Right-side version; new comment anchors record it as `patchHash`. */
  versionId?: string
  /** A side is too large to publish; the stack shows a message instead of a diff. */
  omittedReason?: 'too_large'
}

export type CodeViewStackComparison = DiffReviewComparison

export interface CodeViewStackHandle {
  scrollTo: (target: CodeViewScrollTarget, direction?: 1 | -1) => void
  focusComment: (input: { rootCommentId: string; scrollTarget: CodeViewScrollTarget }) => void
  setSelectedLines: (selection: { id: string; range: SelectedLineRange } | null) => void
  clearSelectedLines: () => void
  openCommentComposer: () => boolean
  dismissCommentComposer: () => boolean
}

export function getDirectionalLineScrollTarget(
  handle: { getInstance: () => CodeView<DiffReviewAnnotationMetadata> | undefined },
  target: Extract<CodeViewScrollTarget, { type: 'line' }>,
  direction: 1 | -1,
  inset: number,
): CodeViewScrollTarget | null | undefined {
  const viewer = handle.getInstance()
  if (!viewer) return undefined
  const item = viewer.getRenderedItems().find((candidate) => candidate.id === target.id)
  if (!item || item.type !== 'diff') return undefined
  const itemTop = viewer.getTopForItem(target.id)
  const line = item.instance.getLinePosition(target.lineNumber, target.side)
  if (itemTop === undefined || !line) return undefined

  const lineTop = itemTop + line.top
  const scrollTop = viewer.getScrollTop()
  if (direction === 1) {
    if (lineTop + line.height <= scrollTop + viewer.getHeight() - inset) return null
    return { ...target, align: 'end', offset: inset }
  }

  const stickyHeader = item.element.shadowRoot?.querySelector<HTMLElement>('[data-diffs-header][data-sticky]')
  const topBoundary = scrollTop + (stickyHeader?.getBoundingClientRect().height ?? 0) + inset
  if (lineTop >= topBoundary) return null
  return { ...target, align: 'start', offset: inset }
}

export function getFocusedCommentRootId(
  comments: ProjectedDiffComments | undefined,
  selection: { id: string; range: SelectedLineRange } | null,
): string | undefined {
  const focusedElement = document.activeElement
  let focusedRootId: string | undefined
  if (focusedElement instanceof Element) {
    focusedRootId = focusedElement.closest<HTMLElement>('[data-diff-comment-root-id]')?.dataset.diffCommentRootId
  }
  if (!selection || !comments) return focusedRootId
  const focusedThread = focusedRootId
    ? comments.threads.find((thread) => thread.root.id === focusedRootId)
    : undefined
  if (focusedThread && findFirstOverlappingDiffThread([focusedThread], selection)) return focusedRootId
  return findFirstOverlappingDiffThread(comments.threads, selection)?.root.id
}

export function toSelectedLines(
  focusedTarget: DiffNavigationTarget | null | undefined,
  keyboardRange: DiffKeyboardRange | null | undefined,
): { id: string; range: SelectedLineRange } | null {
  if (keyboardRange) {
    return {
      id: keyboardRange.anchor.fileId,
      range: {
        start: keyboardRange.anchor.lineNumber,
        side: keyboardRange.anchor.side,
        end: keyboardRange.head.lineNumber,
        endSide: keyboardRange.head.side,
      },
    }
  }
  if (focusedTarget?.kind !== 'line') return null
  return {
    id: focusedTarget.fileId,
    range: {
      start: focusedTarget.lineNumber,
      side: focusedTarget.side,
      end: focusedTarget.lineNumber,
      endSide: focusedTarget.side,
    },
  }
}

type DeliveryMode = 'send' | 'send-and-resolve'
const DeliveryModeSchema = Schema.Literals(['send', 'send-and-resolve'])
const DiffStyleSchema = Schema.Literals(['unified', 'split'])
type Selection = { id: string; range: SelectedLineRange }
type ActiveComposer = { readonly fileId: string; readonly range: SelectedLineRange }
type ReplyHandler = (input: {
  taskId: string
  rootCommentId: string
  contentText: string
  contentJson: string
}) => Promise<boolean>
type EditHandler = (input: { commentId: string; contentText: string; contentJson: string }) => Promise<boolean>
type CreateHandler = (input: DiffCommentComposerSubmission) => Promise<boolean>

// What the React `CodeViewStackHandle` methods did. A parent cannot call a child, so it passes the next one as a prop: `{ id, action }` runs once per new `id`.
// The stack ignores the command it mounts with. `openCommentComposer` and `dismissCommentComposer` answer with `HandledCommand({ id, handled })`, which is what their boolean returns were.
export type CodeViewStackAction =
  | { readonly _tag: 'scrollTo'; readonly target: CodeViewScrollTarget; readonly direction?: 1 | -1 | undefined }
  | { readonly _tag: 'focusComment'; readonly rootCommentId: string; readonly scrollTarget: CodeViewScrollTarget }
  | { readonly _tag: 'setSelectedLines'; readonly selection: Selection | null }
  | { readonly _tag: 'clearSelectedLines' }
  | { readonly _tag: 'openCommentComposer' }
  | { readonly _tag: 'dismissCommentComposer' }

export const CodeViewStackCommand = Schema.Struct({ id: Schema.Number, action: opaque<CodeViewStackAction>() })

/* ------------------------------------------------------------------------------------------------ */
/* Slot components: what Pierre's custom header and annotation slots draw                           */
/* ------------------------------------------------------------------------------------------------ */

const HeaderEvents = UiSchema.TaggedEnum({
  PressedHeaderControl: {},
  ChangedReviewed: { fileId: Schema.String, reviewed: Schema.Boolean },
  ChangedCollapsed: { fileId: Schema.String, collapsed: Schema.Boolean },
  RequestedOpenInEditor: { fileId: Schema.String },
  RequestedCopyFileLink: { fileId: Schema.String },
  RequestedCopyFilePath: { fileId: Schema.String },
})

const HeaderMessage = UiSchema.TaggedEnum({
  ClickedReviewed: { reviewed: Schema.Boolean },
  ClickedCollapsed: { collapsed: Schema.Boolean },
  ClickedOpenInEditor: {},
  ClickedCopyLink: {},
  ClickedCopyPath: {},
})

const FileHeaderProps = Schema.Struct({
    fileId: Schema.String,
    path: Schema.String,
    changeType: Schema.Literals(['modified', 'added', 'deleted', 'renamed']),
    additions: Schema.Number,
    deletions: Schema.Number,
    commentCount: Schema.Number,
    generated: Schema.Boolean,
    reviewed: Schema.Boolean,
    collapsed: Schema.Boolean,
    keyboardFocused: Schema.Boolean,
    canOpenInEditor: Schema.Boolean,
    canCopyLink: Schema.Boolean,
    canCopyPath: Schema.Boolean,
})
type FileHeaderInput = typeof FileHeaderProps.Type

const FileHeaderDef = Html.component({
  name: 'UiCodeViewFileHeader',
  props: FileHeaderProps,
  model: Schema.Null,
  message: HeaderMessage,
  events: HeaderEvents,
  restore: false,
})

// The pointer action came first in React, then the change.
const FileHeader = FileHeaderDef.make({
  init: ($) => $.set(null),
  update: {
    ClickedReviewed: ($, { reviewed }) =>
      $.emit(HeaderEvents.PressedHeaderControl()).emit(HeaderEvents.ChangedReviewed({ fileId: $.props.fileId, reviewed })),
    ClickedCollapsed: ($, { collapsed }) =>
      $.emit(HeaderEvents.PressedHeaderControl()).emit(HeaderEvents.ChangedCollapsed({ fileId: $.props.fileId, collapsed })),
    ClickedOpenInEditor: ($) =>
      $.emit(HeaderEvents.PressedHeaderControl()).emit(HeaderEvents.RequestedOpenInEditor({ fileId: $.props.fileId })),
    ClickedCopyLink: ($) =>
      $.emit(HeaderEvents.PressedHeaderControl()).emit(HeaderEvents.RequestedCopyFileLink({ fileId: $.props.fileId })),
    ClickedCopyPath: ($) =>
      $.emit(HeaderEvents.PressedHeaderControl()).emit(HeaderEvents.RequestedCopyFilePath({ fileId: $.props.fileId })),
  },
  view: (h) => {
    const p = h.props
    return DiffFileHeader<typeof HeaderMessage.Type>(h, {
      fileId: p.fileId,
      path: p.path,
      changeType: p.changeType,
      additions: p.additions,
      deletions: p.deletions,
      commentCount: p.commentCount,
      generated: p.generated,
      reviewed: p.reviewed,
      collapsed: p.collapsed,
      keyboardFocused: p.keyboardFocused,
      onReviewedChange: (reviewed) => HeaderMessage.ClickedReviewed({ reviewed }),
      onCollapsedChange: (collapsed) => HeaderMessage.ClickedCollapsed({ collapsed }),
      onOpenInEditor: p.canOpenInEditor ? HeaderMessage.ClickedOpenInEditor() : undefined,
      onCopyLink: p.canCopyLink ? HeaderMessage.ClickedCopyLink() : undefined,
      onCopyPath: p.canCopyPath ? HeaderMessage.ClickedCopyPath() : undefined,
    })
  },
})

const MissingHeaderEvents = UiSchema.TaggedEnum({ ToggledMissingCollapsed: { id: Schema.String } })
const MissingHeaderMessage = UiSchema.TaggedEnum({ ClickedToggle: {} })

const MissingHeaderProps = Schema.Struct({ id: Schema.String, label: Schema.String, collapsed: Schema.Boolean })
type MissingHeaderInput = typeof MissingHeaderProps.Type

const MissingHeader = Html.component({
  name: 'UiCodeViewMissingHeader',
  props: MissingHeaderProps,
  model: Schema.Null,
  message: MissingHeaderMessage,
  events: MissingHeaderEvents,
  restore: false,
}).make({
  init: ($) => $.set(null),
  update: {
    ClickedToggle: ($) => $.emit(MissingHeaderEvents.ToggledMissingCollapsed({ id: $.props.id })),
  },
  view: (h) => {
    const { label, collapsed } = h.props
    return h.div
      .class('flex min-h-10 items-center gap-2 border-b border-border/80 bg-muted/70 px-2 font-mono text-sm')
      .children(
        Button(h, { variant: 'ghost', size: 'icon', class: 'size-7 shrink-0' })
          .attr('aria-label', collapsed ? `Expand ${label}` : `Collapse ${label}`)
          .on('click', MissingHeaderMessage.ClickedToggle())
          .children(
            collapsed
              ? Icon(h, 'ChevronRight', ChevronRight, { class: 'size-3.5' })
              : Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3.5' }),
          ),
        h.span.class('min-w-0 truncate').attr('title', label).children(label),
        h.span.class('shrink-0 text-xs text-muted-foreground').children('missing file'),
      )
  },
})

const AnnotationEvents = UiSchema.TaggedEnum({
  DismissedComposer: {},
  RequestedCopyCommentLink: { rootCommentId: Schema.String },
  RequestedDeleteComment: { commentId: Schema.String },
  RequestedResolveComment: { commentId: Schema.String, isResolved: Schema.Boolean },
  RequestedDeliverThread: { rootCommentId: Schema.String, mode: DeliveryModeSchema },
  RequestedChangeDeliveryMode: { mode: DeliveryModeSchema },
})

const AnnotationMessage = UiSchema.TaggedEnum({
  RequestedDismissComposer: {},
  RequestedCopyLink: { rootCommentId: Schema.String },
  RequestedDelete: { commentId: Schema.String },
  RequestedResolve: { commentId: Schema.String, isResolved: Schema.Boolean },
  RequestedDeliver: { rootCommentId: Schema.String, mode: DeliveryModeSchema },
  RequestedDeliveryMode: { mode: DeliveryModeSchema },
})

const AnnotationProps = Schema.Struct({
  metadata: opaque<DiffReviewAnnotationMetadata>(),
  spanSide: Schema.optional(Schema.Literals(['additions', 'deletions'])),
  diffStyle: DiffStyleSchema,
  taskId: Schema.optional(Schema.String),
  currentUserId: Schema.optional(Schema.String),
  deliveryMode: Schema.optional(DeliveryModeSchema),
  deliveryCapability: Schema.optional(opaque<ArtifactDeliveryCapability>()),
  canChangeDeliveryMode: Schema.Boolean,
  canCopyLink: Schema.Boolean,
  canDelete: Schema.Boolean,
  canResolve: Schema.Boolean,
  canDeliver: Schema.Boolean,
  onCreateComment: Schema.optional(opaque<CreateHandler>()),
  onReply: Schema.optional(opaque<ReplyHandler>()),
  onEdit: Schema.optional(opaque<EditHandler>()),
  replyRequest: Schema.optional(Schema.Struct({ rootId: Schema.String, requestId: Schema.Number })),
})

type AnnotationInput = typeof AnnotationProps.Type

const Annotation = Html.component({
  name: 'UiCodeViewAnnotation',
  props: AnnotationProps,
  model: Schema.Null,
  message: AnnotationMessage,
  events: AnnotationEvents,
  restore: false,
}).make({
  init: ($) => $.set(null),
  update: {
    RequestedDismissComposer: ($) => $.emit(AnnotationEvents.DismissedComposer()),
    RequestedCopyLink: ($, { rootCommentId }) => $.emit(AnnotationEvents.RequestedCopyCommentLink({ rootCommentId })),
    RequestedDelete: ($, { commentId }) => $.emit(AnnotationEvents.RequestedDeleteComment({ commentId })),
    RequestedResolve: ($, { commentId, isResolved }) =>
      $.emit(AnnotationEvents.RequestedResolveComment({ commentId, isResolved })),
    RequestedDeliver: ($, { rootCommentId, mode }) =>
      $.emit(AnnotationEvents.RequestedDeliverThread({ rootCommentId, mode })),
    RequestedDeliveryMode: ($, { mode }) => $.emit(AnnotationEvents.RequestedChangeDeliveryMode({ mode })),
  },
  view: (h) => {
    const p = h.props
    const { metadata } = p
    const interactions: DiffCommentThreadInteractions<typeof AnnotationMessage.Type> = {
      taskId: p.taskId,
      currentUserId: p.currentUserId,
      deliveryMode: p.deliveryMode,
      deliveryCapability: p.deliveryCapability,
      onReply: p.onReply,
      onEdit: p.onEdit,
      replyRequest: p.replyRequest,
      onDelete: p.canDelete ? ({ commentId }) => AnnotationMessage.RequestedDelete({ commentId }) : undefined,
      onCopyLink: p.canCopyLink
        ? ({ rootCommentId }) => AnnotationMessage.RequestedCopyLink({ rootCommentId })
        : undefined,
      onResolve: p.canResolve
        ? ({ commentId, isResolved }) => AnnotationMessage.RequestedResolve({ commentId, isResolved })
        : undefined,
      onDeliver: p.canDeliver
        ? ({ rootCommentId, mode }) => AnnotationMessage.RequestedDeliver({ rootCommentId, mode })
        : undefined,
      onDeliveryModeChange: p.canChangeDeliveryMode
        ? (mode) => AnnotationMessage.RequestedDeliveryMode({ mode })
        : undefined,
    }
    const content = () => {
      if (metadata.kind === 'diff-loading') {
        return DiffLoadingSkeleton(h, { diffStyle: p.diffStyle })
      }
      if (metadata.kind === 'diff-comment-composer') {
        if (!p.taskId || !p.onCreateComment) {
          return null
        }
        return DiffCommentComposer(h, {
          key: `${metadata.range.side ?? ''}:${metadata.range.start}:${metadata.range.endSide ?? ''}:${metadata.range.end}`,
          props: {
            taskId: p.taskId,
            repoId: metadata.repoId,
            path: metadata.path,
            patchHash: metadata.patchHash,
            sourceVersionId: metadata.sourceVersionId,
            selectedDiff: metadata.selectedDiff,
            range: metadata.range,
            onSubmit: p.onCreateComment,
          },
          onEmit: { RequestedDismiss: () => AnnotationMessage.RequestedDismissComposer() },
        })
      }
      if (metadata.kind === 'diff-comment-thread') {
        return DiffCommentThreadWith(h, { key: metadata.thread.root.id, thread: metadata.thread, interactions })
      }
      return DiffCommentFileSection(h, {
        repoId: metadata.repoId,
        path: metadata.path,
        threads: metadata.threads,
        missing: metadata.missing,
        interactions,
      })
    }
    return h.div
      .class(
        cn(
          '[word-break:normal] wrap-break-word',
          p.spanSide === 'deletions' && '-mr-[50cqi]',
          p.spanSide === 'additions' && '-ml-[50cqi]',
        ),
      )
      .attrs({ 'data-split-annotation-span': p.spanSide })
      .children(content())
  },
})

/* ------------------------------------------------------------------------------------------------ */
/* The imperative controller over Pierre's vanilla CodeView                                          */
/* ------------------------------------------------------------------------------------------------ */

export interface CodeViewStackInput {
  readonly props: CodeViewStackProps
  readonly activeComposer: ActiveComposer | null
  readonly collapsedMissingIds: ReadonlySet<string>
  readonly replyRequest: { readonly rootId: string; readonly requestId: number } | null
  readonly shikiTheme: string
}

type SlotEvent =
  | typeof HeaderEvents.Type
  | typeof MissingHeaderEvents.Type
  | typeof AnnotationEvents.Type

type StackResult =
  | { readonly kind: 'lineEntered'; readonly target: DiffNavigationTarget }
  | { readonly kind: 'lineClicked'; readonly target: DiffNavigationTarget; readonly extendRange: boolean }
  | {
      readonly kind: 'range'
      readonly fileId: string
      readonly range: SelectedLineRange | null
      readonly openComposer: boolean
    }
  | { readonly kind: 'slot'; readonly event: SlotEvent }

interface SlotHandle<Props> {
  readonly setProps: (props: Props) => void
  readonly dispose: () => void
}

// How to host a tree on a node Pierre owns: pass `BrowserHost.mountEffect(component, props, host, { head: false, key, onEmit })`.
const openSlotRoot = <Props>(
  mounting: Effect.Effect<{ readonly setProps: (props: Props) => void }, never, Scope.Scope>,
  props: Props,
): SlotHandle<Props> => {
  const scope = Scope.makeUnsafe()
  let root: { readonly setProps: (props: Props) => void } | undefined
  let latest = props
  const fiber = Effect.runFork(
    mounting.pipe(
      Scope.provide(scope),
      Effect.tap((mounted) =>
        Effect.sync(() => {
          root = mounted
          mounted.setProps(latest)
        }),
      ),
    ),
  )
  return {
    setProps: (next) => {
      latest = next
      root?.setProps(next)
    },
    dispose: () => {
      root = undefined
      Effect.runFork(Fiber.interrupt(fiber).pipe(Effect.andThen(Scope.close(scope, Exit.void))))
    },
  }
}

// A spec's props are always those of its own kind, so the handle takes them as `object`.
const openKindRoot = <Props extends object>(
  mounting: Effect.Effect<{ readonly setProps: (props: Props) => void }, never, Scope.Scope>,
  props: Props,
): SlotHandle<object> => {
  const handle = openSlotRoot(mounting, props)
  // SAFETY: reconcileSlots passes a host only the props built for its kind.
  return { setProps: (next) => handle.setProps(next as Props), dispose: handle.dispose }
}

const shallowEqual = (a: object, b: object): boolean => {
  const left = Object.entries(a)
  if (left.length !== Object.keys(b).length) {
    return false
  }
  return left.every(([name, value]) => Object.is(value, Reflect.get(b, name)))
}

// Reuses the last value while every dependency is the same object.
const memoOf = <A>() => {
  let last: { readonly deps: readonly unknown[]; readonly value: A } | undefined
  return (deps: readonly unknown[], compute: () => A): A => {
    if (last !== undefined && last.deps.length === deps.length && last.deps.every((dep, i) => dep === deps[i])) {
      return last.value
    }
    const value = compute()
    last = { deps, value }
    return value
  }
}

interface SlotHost {
  readonly kind: string
  readonly element: HTMLElement
  props: object | undefined
  handle: SlotHandle<object> | undefined
}

interface SlotSpec {
  readonly key: string
  readonly slot: string
  readonly kind: string
  readonly props: object | undefined
  readonly open: (host: HTMLElement, key: string, emit: (event: SlotEvent) => void, props: object) => SlotHandle<object>
}

const noopRender = () => undefined

const openCodeViewStack = (
  node: HTMLElement,
  first: CodeViewStackInput,
  emit: (result: StackResult) => void,
) => {
  const instanceId = crypto.randomUUID()
  const versionState = createCodeViewItemVersionState()
  const effectiveCollapsedMemo = memoOf<ReadonlySet<string>>()
  const placementMemo = memoOf<DiffReviewCommentPlacement>()
  const modelMemo = memoOf<readonly DiffReviewCodeViewItem[]>()
  const filesByIdMemo = memoOf<ReadonlyMap<string, CodeViewStackFile>>()
  const comparisonsMemo = memoOf<ReadonlyMap<string, CodeViewStackComparison>>()
  const selectionMemo = memoOf<Selection | null>()
  const slots = new Map<string, { element: HTMLElement; hosts: Map<string, SlotHost> }>()
  let input = first
  let handledCommand = first.props.command?.id
  let prevManaged: CodeViewOptions<DiffReviewAnnotationMetadata> | undefined
  let prevItems: readonly DiffReviewCodeViewItem[] | undefined
  let snapshot: CodeViewSlotSnapshot<DiffReviewAnnotationMetadata> | undefined
  let observer: MutationObserver | null = null
  let highlightTimeout: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  const emitSlot = (event: SlotEvent) => emit({ kind: 'slot', event })

  // Pierre compares options key by key, so every function here keeps one identity for the life of the view.
  const selectRange = (fileId: string, range: SelectedLineRange | null, openComposer: boolean) =>
    emit({ kind: 'range', fileId, range, openComposer })
  const handlers: Pick<
    CodeViewOptions<DiffReviewAnnotationMetadata>,
    'onLineEnter' | 'onLineClick' | 'onLineSelectionStart' | 'onLineSelectionChange' | 'onLineSelected' | 'onGutterUtilityClick'
  > = {
    onLineEnter: (line, item) => {
      if (!('annotationSide' in line)) {
        return
      }
      emit({
        kind: 'lineEntered',
        target: {
          id: `line:${item.item.id}:${line.annotationSide}:${line.lineNumber}`,
          kind: 'line',
          fileId: item.item.id,
          lineNumber: line.lineNumber,
          side: line.annotationSide,
        },
      })
    },
    onLineClick: (line, item) => {
      if (!('annotationSide' in line)) {
        return
      }
      if (document.getSelection()?.isCollapsed === false) {
        return
      }
      emit({
        kind: 'lineClicked',
        target: {
          id: `line:${item.item.id}:${line.annotationSide}:${line.lineNumber}`,
          kind: 'line',
          fileId: item.item.id,
          lineNumber: line.lineNumber,
          side: line.annotationSide,
        },
        extendRange: line.event.shiftKey,
      })
    },
    onLineSelectionStart: (range, item) => selectRange(item.item.id, range, false),
    onLineSelectionChange: (range, item) => selectRange(item.item.id, range, false),
    onLineSelected: (range, item) => selectRange(item.item.id, range, true),
    onGutterUtilityClick: (range, item) => selectRange(item.item.id, range, true),
  }

  const managedOptions = (): CodeViewOptions<DiffReviewAnnotationMetadata> => {
    const { diffStyle, reviewEnabled } = input.props
    const review = reviewEnabled !== false
    return {
      theme: input.shikiTheme,
      diffStyle,
      layout: CODE_VIEW_LAYOUT,
      itemMetrics: CODE_VIEW_ITEM_METRICS,
      diffIndicators: 'classic',
      lineDiffType: 'word-alt',
      overflow: 'wrap',
      enableGutterUtility: review,
      enableLineSelection: review,
      controlledSelection: true,
      stickyHeaders: true,
      onLineEnter: handlers.onLineEnter,
      onLineClick: handlers.onLineClick,
      onLineSelectionStart: review ? handlers.onLineSelectionStart : undefined,
      onLineSelectionChange: review ? handlers.onLineSelectionChange : undefined,
      onLineSelected: review ? handlers.onLineSelected : undefined,
      onGutterUtilityClick: review ? handlers.onGutterUtilityClick : undefined,
      unsafeCSS: REVIEW_STACK_UNSAFE_CSS,
      onSelectedLinesChange: undefined,
      createEditor: undefined,
      renderCustomHeader: noopRender,
    }
  }

  const instance = new CodeView<DiffReviewAnnotationMetadata>(managedOptions(), first.props.workerPool, true)
  instance.setup(node)

  const selectedLines = () =>
    selectionMemo([input.props.focusedTarget, input.props.keyboardRange], () =>
      toSelectedLines(input.props.focusedTarget, input.props.keyboardRange),
    )

  const itemsOf = (): readonly DiffReviewCodeViewItem[] => {
    const { props, activeComposer, collapsedMissingIds } = input
    const filesById = filesByIdMemo([props.files], () => new Map(props.files.map((file) => [file.id, file])))
    const comparisonsByFileId = comparisonsMemo(
      [props.comparisons],
      () => new Map(props.comparisons.map((comparison) => [comparison.fileId, comparison])),
    )
    const collapsed = effectiveCollapsedMemo([props.collapsedIds, collapsedMissingIds], () =>
      collapsedMissingIds.size === 0 ? props.collapsedIds : new Set([...props.collapsedIds, ...collapsedMissingIds]),
    )
    const canCreate = props.onCreateComment !== undefined
    const placement = placementMemo([activeComposer, comparisonsByFileId, filesById, props.comments, canCreate, props.taskId], () => {
      if (!activeComposer) {
        return props.comments ?? {}
      }
      const file = filesById.get(activeComposer.fileId)
      if (!file?.versionId || !props.taskId || !canCreate) {
        return props.comments ?? {}
      }
      const annotationsByFile = new Map<string, DiffReviewCommentPlacementAnnotation[]>()
      for (const [fileId, annotations] of props.comments?.annotationsByFile ?? []) {
        annotationsByFile.set(fileId, [...annotations])
      }
      const annotations = [...(annotationsByFile.get(file.id) ?? [])]
      const comparison = comparisonsByFileId.get(file.id)
      const fileDiff = comparison ? getComparisonDiff(comparison) : null
      annotations.push({
        side: activeComposer.range.endSide ?? activeComposer.range.side ?? 'additions',
        lineNumber: activeComposer.range.end,
        metadata: {
          kind: 'diff-comment-composer',
          fileId: file.id,
          repoId: file.repoId,
          path: file.path,
          patchHash: file.versionId,
          sourceVersionId: comparison?.sourceVersionId,
          selectedDiff: fileDiff
            ? buildDiffCommentSelectedDiff(fileDiff, selectedLineRangeToAnchorPoints(activeComposer.range))
            : undefined,
          range: activeComposer.range,
        },
      })
      annotationsByFile.set(file.id, annotations)
      return {
        annotationsByFile,
        fileSections: props.comments?.fileSections,
        missingFiles: props.comments?.missingFiles,
      }
    })
    return modelMemo([props.files, props.comparisons, collapsed, placement], () =>
      buildCodeViewModel(props.files, props.comparisons, collapsed, placement, versionState).items,
    )
  }

  /* ---- slots ---- */

  const filesById = () => filesByIdMemo([input.props.files], () => new Map(input.props.files.map((file) => [file.id, file])))

  const headerSpec = (item: CodeViewRenderedItem<DiffReviewAnnotationMetadata>): SlotSpec | undefined => {
    const { props } = input
    if (props.showFileHeaders === false) {
      return undefined
    }
    const file = filesById().get(item.id)
    if (!file) {
      const missing = props.comments?.missingFiles.find((candidate) => candidate.id === item.id)
      if (!missing) {
        return undefined
      }
      return {
        key: 'header',
        slot: CUSTOM_HEADER_SLOT_ID,
        kind: 'missing-header',
        props: {
          id: item.id,
          label: `${missing.repoId}/${missing.path}`,
          collapsed: input.collapsedMissingIds.has(item.id),
        },
        open: (host, key, onEmit, p) =>
          openKindRoot(BrowserHost.mountEffect(MissingHeader, p as MissingHeaderInput, host, { head: false, key, onEmit }), p as MissingHeaderInput),
      }
    }
    // Counts follow the comparison on screen once its diff is built.
    const lineCounts = item.item.type === 'diff' ? getDiffLineCounts(item.item.fileDiff) : file
    const focused = props.focusedTarget && props.focusedTarget.kind !== 'line' ? props.focusedTarget.fileId : null
    return {
      key: 'header',
      slot: CUSTOM_HEADER_SLOT_ID,
      kind: 'file-header',
      props: {
        fileId: file.id,
        path: taskDiffDisplayPath(file),
        changeType: file.changeType,
        additions: lineCounts.additions,
        deletions: lineCounts.deletions,
        commentCount: props.comments?.openRootCountByFile.get(file.id) ?? 0,
        generated: file.generated,
        reviewed: props.reviewedIds.has(file.id),
        collapsed: props.collapsedIds.has(file.id),
        keyboardFocused: focused === file.id,
        canOpenInEditor: props.canOpenInEditor === true,
        canCopyLink: props.canCopyFileLink === true,
        canCopyPath: props.canCopyFilePath === true,
      },
      open: (host, key, onEmit, p) => openKindRoot(BrowserHost.mountEffect(FileHeader, p as FileHeaderInput, host, { head: false, key, onEmit }), p as FileHeaderInput),
    }
  }

  const annotationSpecs = (item: CodeViewRenderedItem<DiffReviewAnnotationMetadata>): readonly SlotSpec[] => {
    const { props } = input
    const annotations = item.item.annotations ?? []
    return annotations.map((annotation, index): SlotSpec => {
      const slot = getLineAnnotationName<DiffReviewAnnotationMetadata>(annotation)
      if (!annotation.metadata) {
        return { key: `annotation:${index}`, slot, kind: 'empty', props: undefined, open: () => ({ setProps: () => undefined, dispose: () => undefined }) }
      }
      const spanSide =
        props.diffStyle === 'split' &&
        item.item.type === 'diff' &&
        isDiffAnnotation<DiffReviewAnnotationMetadata>(annotation) &&
        canSpanSplitRow(item.item.fileDiff, item.item.annotations ?? [], annotation)
          ? annotation.side
          : undefined
      return {
        key: `annotation:${index}`,
        slot,
        kind: 'annotation',
        props: {
          metadata: annotation.metadata,
          spanSide,
          diffStyle: props.diffStyle,
          taskId: props.taskId,
          currentUserId: props.currentUserId,
          deliveryMode: props.deliveryMode,
          deliveryCapability: props.deliveryCapability,
          canChangeDeliveryMode: props.canChangeDeliveryMode === true,
          canCopyLink: props.canCopyCommentLink === true,
          canDelete: props.canDeleteComment === true,
          canResolve: props.canResolveComment === true,
          canDeliver: props.canDeliverThread === true,
          onCreateComment: props.onCreateComment,
          onReply: props.onReplyComment,
          onEdit: props.onEditComment,
          replyRequest: input.replyRequest ?? undefined,
        },
        open: (host, key, onEmit, p) => openKindRoot(BrowserHost.mountEffect(Annotation, p as AnnotationInput, host, { head: false, key, onEmit }), p as AnnotationInput),
      }
    })
  }

  const disposeEntry = (entry: { hosts: Map<string, SlotHost> }) => {
    for (const host of entry.hosts.values()) {
      host.handle?.dispose()
      host.element.remove()
    }
    entry.hosts.clear()
  }

  const reconcileSlots = () => {
    if (disposed) {
      return
    }
    const rendered = snapshot?.items ?? []
    const seen = new Set<string>()
    for (const item of rendered) {
      seen.add(item.id)
      let entry = slots.get(item.id)
      if (entry && entry.element !== item.element) {
        disposeEntry(entry)
        entry = undefined
      }
      if (!entry) {
        entry = { element: item.element, hosts: new Map() }
        slots.set(item.id, entry)
      }
      const header = headerSpec(item)
      const specs = [...(header ? [header] : []), ...annotationSpecs(item)]
      const wanted = new Set(specs.map((spec) => spec.key))
      for (const [key, host] of entry.hosts) {
        if (!wanted.has(key)) {
          host.handle?.dispose()
          host.element.remove()
          entry.hosts.delete(key)
        }
      }
      specs.forEach((spec, position) => {
        let host = entry.hosts.get(spec.key)
        if (host && host.kind !== spec.kind) {
          host.handle?.dispose()
          host.element.remove()
          entry.hosts.delete(spec.key)
          host = undefined
        }
        if (!host) {
          const element = document.createElement('div')
          element.setAttribute('slot', spec.slot)
          host = { kind: spec.kind, element, props: undefined, handle: undefined }
          entry.hosts.set(spec.key, host)
        }
        if (host.element.getAttribute('slot') !== spec.slot) {
          host.element.setAttribute('slot', spec.slot)
        }
        const children = entry.element.children
        if (children[position] !== host.element) {
          entry.element.insertBefore(host.element, children[position] ?? null)
        }
        if (spec.props === undefined) {
          return
        }
        if (host.handle === undefined) {
          host.props = spec.props
          host.handle = spec.open(host.element, `${instanceId}:${item.id}:${spec.key}`, emitSlot, spec.props)
        } else if (host.props === undefined || !shallowEqual(host.props, spec.props)) {
          host.props = spec.props
          host.handle.setProps(spec.props)
        }
      })
    }
    for (const [id, entry] of slots) {
      if (!seen.has(id)) {
        disposeEntry(entry)
        slots.delete(id)
      }
    }
  }

  const coordinator = {
    hasHeaderRenderers: true,
    hasAnnotationRenderer: true,
    hasGutterRenderer: false,
    onSnapshotChange: (next: CodeViewSlotSnapshot<DiffReviewAnnotationMetadata> | undefined) => {
      snapshot = next
      reconcileSlots()
    },
  }

  const sameItems = (a: readonly unknown[] | undefined, b: readonly unknown[]) =>
    a !== undefined && a.length === b.length && a.every((item, index) => item === b[index])

  const apply = () => {
    const managed = managedOptions()
    let shouldRender = false
    if (!prevManaged || !areOptionsEqual(managed, prevManaged)) {
      if (prevManaged) {
        instance.setOptions(managed)
        shouldRender = true
      }
      prevManaged = managed
    }
    const items = itemsOf()
    if (items !== prevItems) {
      if (sameItems(prevItems, items)) {
        prevItems = items
      } else if (prevItems !== undefined && items.length > prevItems.length && prevItems.every((item, i) => item === items[i])) {
        const added = items.slice(prevItems.length)
        prevItems = items
        instance.addItems(added as CodeViewItem<DiffReviewAnnotationMetadata>[])
      } else {
        prevItems = items
        instance.setItems(items as CodeViewItem<DiffReviewAnnotationMetadata>[])
        shouldRender = true
      }
    }
    instance.setSelectedLines(selectedLines(), { notify: false })
    const slotPublish = instance.setSlotCoordinator(coordinator)
    if (shouldRender || slotPublish) {
      instance.render(true)
    }
    reconcileSlots()
  }

  const focusComment = (rootCommentId: string, scrollTarget: CodeViewScrollTarget) => {
    observer?.disconnect()
    const selector = `[data-diff-comment-root-id="${CSS.escape(rootCommentId)}"]`
    const focusThread = () => {
      const thread = node.querySelector<HTMLElement>(selector)
      if (!thread) {
        return false
      }
      observer?.disconnect()
      observer = null
      thread.focus({ preventScroll: true })
      thread.classList.add('rounded-none', 'outline', 'outline-2', 'outline-accent')
      if (highlightTimeout) {
        clearTimeout(highlightTimeout)
      }
      highlightTimeout = setTimeout(() => {
        thread.classList.remove('rounded-none', 'outline', 'outline-2', 'outline-accent')
        highlightTimeout = null
      }, 1600)
      return true
    }
    const next = new MutationObserver(focusThread)
    observer = next
    next.observe(node, { childList: true, subtree: true })
    instance.scrollTo(scrollTarget)
    focusThread()
  }

  const runCommand = (action: CodeViewStackAction) => {
    switch (action._tag) {
      case 'scrollTo': {
        const { target, direction } = action
        if (target.type === 'line' && target.align === 'nearest') {
          const inset = node.clientHeight * KEYBOARD_FOCUS_SCROLL_INSET_RATIO
          const resolved = direction
            ? getDirectionalLineScrollTarget({ getInstance: () => instance }, target, direction, inset)
            : undefined
          if (resolved === null) {
            return
          }
          instance.scrollTo(resolved ?? { ...target, offset: inset })
          return
        }
        instance.scrollTo(target)
        return
      }
      case 'focusComment':
        focusComment(action.rootCommentId, action.scrollTarget)
        return
      case 'setSelectedLines':
        instance.setSelectedLines(action.selection, { notify: false })
        return
      case 'clearSelectedLines':
        instance.clearSelectedLines({ notify: false })
        return
      case 'openCommentComposer':
      case 'dismissCommentComposer':
        return
    }
  }

  apply()

  return {
    update: (next: CodeViewStackInput) => {
      input = next
      apply()
      const command = next.props.command
      if (command !== undefined && command.id !== handledCommand) {
        handledCommand = command.id
        runCommand(command.action)
      }
    },
    dispose: () => {
      disposed = true
      observer?.disconnect()
      observer = null
      if (highlightTimeout) {
        clearTimeout(highlightTimeout)
      }
      highlightTimeout = null
      for (const entry of slots.values()) {
        disposeEntry(entry)
      }
      slots.clear()
      instance.cleanUp()
    },
  }
}

type DiffReviewCommentPlacementAnnotation = NonNullable<
  DiffReviewCommentPlacement['annotationsByFile']
> extends ReadonlyMap<string, readonly (infer A)[]>
  ? A
  : never

const DrawCodeViewStack = Mount.makeStream(
  'UiDrawCodeViewStack',
  { args: { input: opaque<CodeViewStackInput>() } },
  (node: HTMLElement, _args, changes) =>
    Stream.callback<StackResult>(
      Effect.fnUntraced(function* (queue) {
        let stack: ReturnType<typeof openCodeViewStack> | undefined
        yield* Effect.addFinalizer(() => Effect.sync(() => stack?.dispose()))
        yield* Stream.runForEach(changes, ({ input }) =>
          Effect.sync(() => {
            if (stack === undefined) {
              stack = openCodeViewStack(node, input, (result) => Queue.offerUnsafe(queue, result))
              return
            }
            stack.update(input)
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

interface PointerResult {
  readonly clientX: number
  readonly clientY: number
  readonly target: EventTarget | null
}

// React's `onPointerMove` on the wrapper, with the event's target.
const TrackCodeViewPointer = Mount.makeStream('UiTrackCodeViewPointer', {}, (node: HTMLElement) =>
  Stream.callback<PointerResult>(
    Effect.fnUntraced(function* (queue) {
      const listener = (event: PointerEvent) =>
        Queue.offerUnsafe(queue, { clientX: event.clientX, clientY: event.clientY, target: event.target })
      node.addEventListener('pointermove', listener)
      yield* Effect.addFinalizer(() => Effect.sync(() => node.removeEventListener('pointermove', listener)))
    }),
  ),
)

/* ------------------------------------------------------------------------------------------------ */
/* The stack                                                                                         */
/* ------------------------------------------------------------------------------------------------ */

export interface CodeViewStackProps {
  readonly files: readonly CodeViewStackFile[]
  readonly comparisons: readonly CodeViewStackComparison[]
  readonly comments?: ProjectedDiffComments | undefined
  readonly diffStyle: 'unified' | 'split'
  readonly reviewedIds: ReadonlySet<string>
  readonly collapsedIds: ReadonlySet<string>
  readonly focusedTarget?: DiffNavigationTarget | null | undefined
  readonly keyboardRange?: DiffKeyboardRange | null | undefined
  readonly showFocusHints?: boolean | undefined
  readonly isFullscreen?: boolean | undefined
  readonly canOpenInEditor?: boolean | undefined
  readonly canCopyFileLink?: boolean | undefined
  readonly canCopyFilePath?: boolean | undefined
  readonly canCopyCommentLink?: boolean | undefined
  readonly taskId?: string | undefined
  readonly currentUserId?: string | undefined
  readonly deliveryMode?: DeliveryMode | undefined
  readonly deliveryCapability?: ArtifactDeliveryCapability | undefined
  readonly canChangeDeliveryMode?: boolean | undefined
  readonly onCreateComment?: CreateHandler | undefined
  readonly onReplyComment?: ReplyHandler | undefined
  readonly onEditComment?: EditHandler | undefined
  readonly canDeleteComment?: boolean | undefined
  readonly canResolveComment?: boolean | undefined
  readonly canDeliverThread?: boolean | undefined
  readonly reviewEnabled?: boolean | undefined
  readonly showFileHeaders?: boolean | undefined
  readonly workerPool?: WorkerPoolManager | undefined
  readonly command?: { readonly id: number; readonly action: CodeViewStackAction } | undefined
}

export const CodeViewStackPropsSchema = Schema.Struct({
  files: opaque<readonly CodeViewStackFile[]>(),
  comparisons: opaque<readonly CodeViewStackComparison[]>(),
  comments: Schema.optional(opaque<ProjectedDiffComments | undefined>()),
  diffStyle: DiffStyleSchema,
  reviewedIds: opaque<ReadonlySet<string>>(),
  collapsedIds: opaque<ReadonlySet<string>>(),
  focusedTarget: Schema.optional(opaque<DiffNavigationTarget | null | undefined>()),
  keyboardRange: Schema.optional(opaque<DiffKeyboardRange | null | undefined>()),
  showFocusHints: Schema.optional(Schema.Boolean),
  isFullscreen: Schema.optional(Schema.Boolean),
  canOpenInEditor: Schema.optional(Schema.Boolean),
  canCopyFileLink: Schema.optional(Schema.Boolean),
  canCopyFilePath: Schema.optional(Schema.Boolean),
  canCopyCommentLink: Schema.optional(Schema.Boolean),
  taskId: Schema.optional(Schema.String),
  currentUserId: Schema.optional(Schema.String),
  deliveryMode: Schema.optional(DeliveryModeSchema),
  deliveryCapability: Schema.optional(opaque<ArtifactDeliveryCapability>()),
  canChangeDeliveryMode: Schema.optional(Schema.Boolean),
  onCreateComment: Schema.optional(opaque<CreateHandler | undefined>()),
  onReplyComment: Schema.optional(opaque<ReplyHandler | undefined>()),
  onEditComment: Schema.optional(opaque<EditHandler | undefined>()),
  canDeleteComment: Schema.optional(Schema.Boolean),
  canResolveComment: Schema.optional(Schema.Boolean),
  canDeliverThread: Schema.optional(Schema.Boolean),
  reviewEnabled: Schema.optional(Schema.Boolean),
  showFileHeaders: Schema.optional(Schema.Boolean),
  workerPool: Schema.optional(opaque<WorkerPoolManager | undefined>()),
  command: Schema.optional(CodeViewStackCommand),
})

export const CodeViewStackEvents = UiSchema.TaggedEnum({
  MovedPointer: {
    clientX: Schema.Number,
    clientY: Schema.Number,
    target: opaque<EventTarget | null>(),
  },
  PointedTarget: {
    target: opaque<DiffNavigationTarget>(),
    immediate: Schema.Boolean,
    extendRange: Schema.Boolean,
  },
  ChangedPointerRange: { fileId: Schema.String, range: Schema.NullOr(opaque<SelectedLineRange>()) },
  RequestedPointerReviewAction: {},
  ChangedReviewed: { fileId: Schema.String, reviewed: Schema.Boolean },
  ChangedCollapsed: { fileId: Schema.String, collapsed: Schema.Boolean },
  RequestedOpenInEditor: { fileId: Schema.String },
  RequestedCopyFileLink: { fileId: Schema.String },
  RequestedCopyFilePath: { fileId: Schema.String },
  RequestedCopyCommentLink: { rootCommentId: Schema.String },
  RequestedDeleteComment: { commentId: Schema.String },
  RequestedResolveComment: { commentId: Schema.String, isResolved: Schema.Boolean },
  RequestedDeliverThread: { rootCommentId: Schema.String, mode: DeliveryModeSchema },
  RequestedChangeDeliveryMode: { mode: DeliveryModeSchema },
  HandledCommand: { id: Schema.Number, handled: Schema.Boolean },
})

const CodeViewStackMessage = UiSchema.TaggedEnum({
  ChangedTheme: { shikiTheme: Schema.String },
  MovedPointerInStack: {
    clientX: Schema.Number,
    clientY: Schema.Number,
    target: opaque<EventTarget | null>(),
  },
  EnteredLine: { target: opaque<DiffNavigationTarget>() },
  ClickedLine: { target: opaque<DiffNavigationTarget>(), extendRange: Schema.Boolean },
  ChangedLineRange: {
    fileId: Schema.String,
    range: Schema.NullOr(opaque<SelectedLineRange>()),
    openComposer: Schema.Boolean,
  },
  ReportedSlotEvent: { event: opaque<SlotEvent>() },
  ReceivedCommand: {},
  ResolvedFocusedCommentRoot: { commandId: Schema.Number, rootId: Schema.NullOr(Schema.String) },
})

const ReadFocusedCommentRoot = Command.make(
  'ui/ReadFocusedCommentRoot',
  {
    args: {
      commandId: Schema.Number,
      comments: opaque<ProjectedDiffComments | undefined>(),
      selection: opaque<Selection | null>(),
    },
  },
  ({ commandId, comments, selection }) =>
    Effect.sync(() =>
      CodeViewStackMessage.ResolvedFocusedCommentRoot({
        commandId,
        rootId: getFocusedCommentRootId(comments, selection) ?? null,
      }),
    ),
)

const initialShikiTheme = () => {
  const theme = hasBridge(ThemeBridge) ? readBridge(ThemeBridge)?.theme : undefined
  return theme ? (themeToShiki[theme] ?? 'github-dark') : 'github-dark'
}

const themeStyle = Object.entries(diffThemeStyleOverrides)
  .map(([name, value]) => `${name}: ${String(value)}`)
  .join('; ')

const toMessage = (result: StackResult) => {
  switch (result.kind) {
    case 'lineEntered':
      return CodeViewStackMessage.EnteredLine({ target: result.target })
    case 'lineClicked':
      return CodeViewStackMessage.ClickedLine({ target: result.target, extendRange: result.extendRange })
    case 'range':
      return CodeViewStackMessage.ChangedLineRange({
        fileId: result.fileId,
        range: result.range,
        openComposer: result.openComposer,
      })
    case 'slot':
      return CodeViewStackMessage.ReportedSlotEvent({ event: result.event })
  }
}

// The port of `CodeViewStack`. Draw it as `CodeViewStack(h, { props, onEmit: { ...every CodeViewStackEvents tag } })`.
// React's callback props become events: `onReviewedChange(file, reviewed)` is `ChangedReviewed({ fileId, reviewed })` (look the file up by id); `onOpenInEditor`, `onCopyFileLink`,
// `onCopyFilePath`, `onCopyCommentLink`, `onDeleteComment`, `onResolveComment`, `onDeliverThread`, `onDeliveryModeChange` are events plus a `canX: true` prop where React was given the callback.
// `onCreateComment`, `onReplyComment` and `onEditComment` stay callbacks (the stack needs the answer). `theme` comes from `ThemeBridge`, `workerPool` is the pool React took from `WorkerPoolContext`.
// `onPointerReviewAction` fires as `RequestedPointerReviewAction` just before the header control's own event, as before.
// The ref handle becomes `command` (`{ id, action }`, ids must grow); `openCommentComposer` and `dismissCommentComposer` answer with `HandledCommand({ id, handled })`.
export const CodeViewStack = Html.component({
  name: 'UiCodeViewStack',
  props: CodeViewStackPropsSchema,
  model: Schema.Struct({
    activeComposer: Schema.NullOr(opaque<ActiveComposer>()),
    replyRequest: Schema.NullOr(Schema.Struct({ rootId: Schema.String, requestId: Schema.Number })),
    collapsedMissingIds: opaque<ReadonlySet<string>>(),
    shikiTheme: Schema.String,
    handledCommandId: Schema.NullOr(Schema.Number),
  }),
  message: CodeViewStackMessage,
  events: CodeViewStackEvents,
  restore: false,
}).make({
  init: ({ props }) => ({
    activeComposer: null,
    replyRequest: null,
    collapsedMissingIds: new Set<string>(),
    shikiTheme: initialShikiTheme(),
    handledCommandId: props.command?.id ?? null,
  }),
  update: {
    ChangedTheme: ($, { shikiTheme }) => $.evolve({ shikiTheme }),
    MovedPointerInStack: ($, { clientX, clientY, target }) =>
      $.emit(CodeViewStackEvents.MovedPointer({ clientX, clientY, target })),
    EnteredLine: ($, { target }) =>
      $.emit(CodeViewStackEvents.PointedTarget({ target, immediate: false, extendRange: false })),
    ClickedLine: ($, { target, extendRange }) =>
      $.emit(CodeViewStackEvents.PointedTarget({ target, immediate: true, extendRange })),
    ChangedLineRange: ($, { fileId, range, openComposer }) => {
      const reported = $.emit(CodeViewStackEvents.ChangedPointerRange({ fileId, range }))
      return range && openComposer && $.props.onCreateComment
        ? reported.evolve({ activeComposer: { fileId, range } })
        : reported
    },
    ReportedSlotEvent: ($, { event }) => {
      switch (event._tag) {
        case 'PressedHeaderControl':
          return $.emit(CodeViewStackEvents.RequestedPointerReviewAction())
        case 'ChangedReviewed':
          return $.emit(CodeViewStackEvents.ChangedReviewed({ fileId: event.fileId, reviewed: event.reviewed }))
        case 'ChangedCollapsed':
          return $.emit(CodeViewStackEvents.ChangedCollapsed({ fileId: event.fileId, collapsed: event.collapsed }))
        case 'RequestedOpenInEditor':
          return $.emit(CodeViewStackEvents.RequestedOpenInEditor({ fileId: event.fileId }))
        case 'RequestedCopyFileLink':
          return $.emit(CodeViewStackEvents.RequestedCopyFileLink({ fileId: event.fileId }))
        case 'RequestedCopyFilePath':
          return $.emit(CodeViewStackEvents.RequestedCopyFilePath({ fileId: event.fileId }))
        case 'ToggledMissingCollapsed':
          return $.evolve({
            collapsedMissingIds: (current) => {
              const next = new Set(current)
              if (next.has(event.id)) {
                next.delete(event.id)
              } else {
                next.add(event.id)
              }
              return next
            },
          })
        case 'DismissedComposer':
          return $.evolve({ activeComposer: null })
        case 'RequestedCopyCommentLink':
          return $.emit(CodeViewStackEvents.RequestedCopyCommentLink({ rootCommentId: event.rootCommentId }))
        case 'RequestedDeleteComment':
          return $.emit(CodeViewStackEvents.RequestedDeleteComment({ commentId: event.commentId }))
        case 'RequestedResolveComment':
          return $.emit(
            CodeViewStackEvents.RequestedResolveComment({ commentId: event.commentId, isResolved: event.isResolved }),
          )
        case 'RequestedDeliverThread':
          return $.emit(CodeViewStackEvents.RequestedDeliverThread({ rootCommentId: event.rootCommentId, mode: event.mode }))
        case 'RequestedChangeDeliveryMode':
          return $.emit(CodeViewStackEvents.RequestedChangeDeliveryMode({ mode: event.mode }))
      }
    },
    ReceivedCommand: ($) => {
      const command = $.props.command
      if (command === undefined || command.id === $.model.handledCommandId) {
        return $.model
      }
      const seen = $.evolve({ handledCommandId: command.id })
      if (command.action._tag === 'openCommentComposer') {
        return seen.run(
          ReadFocusedCommentRoot.make({
            commandId: command.id,
            comments: $.props.comments,
            selection: toSelectedLines($.props.focusedTarget, $.props.keyboardRange),
          }),
        )
      }
      if (command.action._tag === 'dismissCommentComposer') {
        return seen
          .evolve({ activeComposer: null })
          .emit(CodeViewStackEvents.HandledCommand({ id: command.id, handled: $.model.activeComposer !== null }))
      }
      return seen
    },
    ResolvedFocusedCommentRoot: ($, { commandId, rootId }) => {
      if (rootId !== null) {
        if (!$.props.onReplyComment) {
          return $.emit(CodeViewStackEvents.HandledCommand({ id: commandId, handled: false }))
        }
        return $.evolve({
          activeComposer: null,
          replyRequest: (current) => ({ rootId, requestId: (current?.requestId ?? 0) + 1 }),
        }).emit(CodeViewStackEvents.HandledCommand({ id: commandId, handled: true }))
      }
      const selection = toSelectedLines($.props.focusedTarget, $.props.keyboardRange)
      if (!selection || !$.props.onCreateComment) {
        return $.emit(CodeViewStackEvents.HandledCommand({ id: commandId, handled: false }))
      }
      return $.evolve({ activeComposer: { fileId: selection.id, range: selection.range } }).emit(
        CodeViewStackEvents.HandledCommand({ id: commandId, handled: true }),
      )
    },
  },
  subscriptions: ({ props }) => [
    ...(hasBridge(ThemeBridge)
      ? [
          Subscription.make(
            'theme',
            bridgeStream(ThemeBridge).pipe(
              Stream.map((context) =>
                CodeViewStackMessage.ChangedTheme({
                  shikiTheme: context?.theme ? (themeToShiki[context.theme] ?? 'github-dark') : 'github-dark',
                }),
              ),
            ),
          ),
        ]
      : []),
    ...(props.command !== undefined
      ? [
          Subscription.make('command', [props.command.id], () =>
            Stream.make(CodeViewStackMessage.ReceivedCommand()),
          ),
        ]
      : []),
  ],
  view: (h, model) => {
    const props = h.props
    const input: CodeViewStackInput = {
      props,
      activeComposer: model.activeComposer,
      collapsedMissingIds: model.collapsedMissingIds,
      replyRequest: model.replyRequest,
      shikiTheme: model.shikiTheme,
    }
    const focused = props.focusedTarget
    return h.div
      .class('flex min-h-0 flex-1 basis-0 flex-col overflow-hidden')
      .onMount(
        TrackCodeViewPointer().pipe(
          Mount.map(({ clientX, clientY, target }) =>
            CodeViewStackMessage.MovedPointerInStack({ clientX, clientY, target }),
          ),
        ),
      )
      .children(
        h.div
          .class(
            'min-h-0 min-w-0 max-w-full flex-1 basis-0 overflow-x-hidden overflow-y-auto bg-background [scrollbar-width:thin]',
          )
          .attr('style', themeStyle)
          .onMount(DrawCodeViewStack({ input }).pipe(Mount.map(toMessage))),
        props.showFocusHints && focused
          ? DiffHotkeyFooter(h, { canExtendRange: focused.kind === 'line', isFullscreen: props.isFullscreen ?? false })
          : null,
      )
  },
})

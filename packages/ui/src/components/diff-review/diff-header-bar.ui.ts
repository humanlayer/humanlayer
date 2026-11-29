import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import {
  CheckCheck,
  ChevronsDown,
  ChevronsUp,
  Ellipsis,
  Link,
  Maximize2,
  MessageSquareText,
  Minimize2,
  RotateCcw,
  X,
} from 'lucide'

import { BulkDeliveryControl } from '../../artifact-viewer-v2/delivery/BulkDeliveryControl.ui'
import type { ArtifactDeliveryCapability } from '../../artifact-viewer-v2/delivery/types'
import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { Button } from '../button.ui'
import { DiffViewToggle } from '../conversation-stream/diff-view-toggle.ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  type DropdownMenuParts,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../dropdown-menu.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'
import {
  DiffComparisonMenuParts,
  diffComparisonMenuProps,
  isDiffComparison,
} from './diff-comparison-control.ui'
import { DiffFileSortToggle } from './diff-file-sort-toggle.ui'
import { ResetReviewDialog } from './reset-review-dialog.ui'
import { ReviewProgress } from './review-progress.ui'
import { ReviewScopeControl } from './review-scope-control.ui'

const DiffStyle = Schema.Literals(['unified', 'split'])
const DiffFileSort = Schema.Literals(['path', 'recent'])
const DiffComparison = Schema.Literals(['since-last-review', 'since-task-start'])
const DeliveryMode = Schema.Literals(['send', 'send-and-resolve'])

// The callbacks of React's props become events; a callback that React checked for (`onFileSortChange`, `onCopyComments`...) becomes the `can*` flag or the optional value it guarded.
// `fileSort` and `comparison` are given only when React had both the value and its handler.
export const DiffHeaderBarProps = Schema.Struct({
  diffStyle: DiffStyle,
  /** False when the pane is too narrow for split view; the toggle then shows unified and is unavailable. */
  splitViewFits: Schema.optional(Schema.Boolean),
  reviewedCount: Schema.Number,
  totalCount: Schema.Number,
  collapsedCount: Schema.Number,
  reviewedLines: Schema.Number,
  totalLines: Schema.Number,
  hideReviewed: Schema.Boolean,
  fileSort: Schema.optional(DiffFileSort),
  comparison: Schema.optional(DiffComparison),
  /** `reviewActions` was given. */
  hasReviewActions: Schema.optional(Schema.Boolean),
  openCommentCount: Schema.optional(Schema.Number),
  deliveryCapability: Schema.optional(opaque<ArtifactDeliveryCapability>()),
  deliveryMode: Schema.optional(DeliveryMode),
  canChangeDeliveryMode: Schema.optional(Schema.Boolean),
  canDeliverComments: Schema.optional(Schema.Boolean),
  canCopyComments: Schema.optional(Schema.Boolean),
  deliveryPending: Schema.optional(Schema.Boolean),
  deliveryError: Schema.optional(Schema.NullOr(Schema.String)),
  canResolveSentComments: Schema.optional(Schema.Boolean),
  canCopyReviewLink: Schema.optional(Schema.Boolean),
  commentsPanelOpen: Schema.optional(Schema.Boolean),
  canToggleCommentsPanel: Schema.optional(Schema.Boolean),
  isFullscreen: Schema.optional(Schema.Boolean),
  canToggleFullscreen: Schema.optional(Schema.Boolean),
})
type DiffHeaderBarProps = typeof DiffHeaderBarProps.Type

export const DiffHeaderBarEvents = UiSchema.TaggedEnum({
  RequestedDiffStyle: { style: DiffStyle },
  RequestedHideReviewed: { hideReviewed: Schema.Boolean },
  RequestedFileSort: { sort: DiffFileSort },
  RequestedComparison: { comparison: DiffComparison },
  RequestedMarkAllReviewed: {},
  RequestedMarkAllUnreviewed: {},
  RequestedCollapseAll: {},
  RequestedExpandAll: {},
  // After the reader confirmed the reset dialog.
  RequestedResetReview: {},
  RequestedDeliveryMode: { mode: DeliveryMode },
  RequestedDeliverComments: { mode: DeliveryMode },
  RequestedCopyComments: {},
  RequestedResolveSentComments: {},
  RequestedCopyReviewLink: {},
  RequestedToggleCommentsPanel: {},
  RequestedToggleFullscreen: {},
  RequestedClose: {},
})

const DiffHeaderBarMessage = UiSchema.TaggedEnum({
  ToggledDiffStyle: { style: DiffStyle },
  PickedReviewScope: { hideReviewed: Schema.Boolean },
  PickedFileSort: { sort: DiffFileSort },
  PickedComparison: { comparison: DiffComparison },
  PickedReviewAction: { value: Schema.String },
  PickedDeliveryMode: { mode: DeliveryMode },
  ClickedDeliverComments: { mode: DeliveryMode },
  ClickedCopyComments: {},
  ClickedResolveSentComments: {},
  ClickedToggleCommentsPanel: {},
  ClickedToggleFullscreen: {},
  ClickedClose: {},
  ConfirmedResetReview: {},
  RequestedCloseResetDialog: {},
})

const REVIEW_ACTIONS = {
  markAllReviewed: 'mark-all-reviewed',
  markAllUnreviewed: 'mark-all-unreviewed',
  collapseAll: 'collapse-all',
  expandAll: 'expand-all',
  reset: 'reset-review',
  copyReviewLink: 'copy-review-link',
} as const

// The element Radix gave focus back to once the reset dialog closed: the trigger of the review actions menu.
const reviewActionsTrigger = () => document.querySelector<HTMLElement>('[aria-label="More review actions"]')

const DiffHeaderBarDef = Html.component({
  name: 'UiDiffHeaderBar',
  props: DiffHeaderBarProps,
  model: Schema.Struct({ resetConfirmOpen: Schema.Boolean }),
  message: DiffHeaderBarMessage,
  events: DiffHeaderBarEvents,
  restore: false,
})

interface ReviewActionEntry {
  readonly value: string
  readonly label: string
}

// The enabled actions in draw order; the kit needs them as data and the view maps over the same list.
const reviewActionEntries = (props: DiffHeaderBarProps): ReadonlyArray<ReviewActionEntry> => {
  const reviewedCount = props.reviewedCount
  const totalCount = props.totalCount
  const collapsedCount = props.collapsedCount
  const entries: Array<ReviewActionEntry> = []
  if (props.hasReviewActions) {
    if (reviewedCount < totalCount) {
      entries.push({ value: REVIEW_ACTIONS.markAllReviewed, label: 'Mark all as reviewed' })
    }
    if (reviewedCount > 0) {
      entries.push({ value: REVIEW_ACTIONS.markAllUnreviewed, label: 'Mark all as unreviewed' })
    }
    if (collapsedCount < totalCount) {
      entries.push({ value: REVIEW_ACTIONS.collapseAll, label: 'Collapse all' })
    }
    if (collapsedCount > 0) {
      entries.push({ value: REVIEW_ACTIONS.expandAll, label: 'Expand all' })
    }
    entries.push({ value: REVIEW_ACTIONS.reset, label: 'Reset review progress' })
  }
  if (props.canCopyReviewLink) {
    entries.push({ value: REVIEW_ACTIONS.copyReviewLink, label: 'Copy review link' })
  }
  return entries
}

const reviewActionEvent = (value: string) => {
  switch (value) {
    case REVIEW_ACTIONS.markAllReviewed:
      return DiffHeaderBarEvents.RequestedMarkAllReviewed()
    case REVIEW_ACTIONS.markAllUnreviewed:
      return DiffHeaderBarEvents.RequestedMarkAllUnreviewed()
    case REVIEW_ACTIONS.collapseAll:
      return DiffHeaderBarEvents.RequestedCollapseAll()
    case REVIEW_ACTIONS.expandAll:
      return DiffHeaderBarEvents.RequestedExpandAll()
    case REVIEW_ACTIONS.copyReviewLink:
      return DiffHeaderBarEvents.RequestedCopyReviewLink()
    default:
      return undefined
  }
}

const reviewMenuChildren = <Msg>(
  h: Html.H<Msg>,
  menu: DropdownMenuParts,
  props: DiffHeaderBarProps,
  entries: ReadonlyArray<ReviewActionEntry>,
) => {
  const item = (value: string, label: string, icon: ReturnType<typeof Icon<Msg>>) =>
    entries.some((entry) => entry.value === value)
      ? DropdownMenuItem(h, menu, {
          value,
          class: 'gap-2',
          children: [
            h.span.class('text-accent [&>svg]:size-4').children(icon),
            h.span.class('text-xs font-medium uppercase tracking-wide').children(label),
          ],
        })
      : null
  const hasAvailableReviewAction = entries.some(
    (entry) => entry.value !== REVIEW_ACTIONS.reset && entry.value !== REVIEW_ACTIONS.copyReviewLink,
  )
  const hasReviewActions = props.hasReviewActions ?? false
  const canCopyReviewLink = props.canCopyReviewLink ?? false
  const actions = hasReviewActions
    ? [
        item(REVIEW_ACTIONS.markAllReviewed, 'Mark all as reviewed', Icon(h, 'CheckCheck', CheckCheck)),
        item(REVIEW_ACTIONS.markAllUnreviewed, 'Mark all as unreviewed', Icon(h, 'X', X)),
        item(REVIEW_ACTIONS.collapseAll, 'Collapse all', Icon(h, 'ChevronsUp', ChevronsUp)),
        item(REVIEW_ACTIONS.expandAll, 'Expand all', Icon(h, 'ChevronsDown', ChevronsDown)),
        hasAvailableReviewAction ? DropdownMenuSeparator(h, menu) : null,
        item(REVIEW_ACTIONS.reset, 'Reset review progress', Icon(h, 'RotateCcw', RotateCcw)),
      ]
    : []
  return [
    ...actions,
    hasReviewActions && canCopyReviewLink ? DropdownMenuSeparator(h, menu) : null,
    canCopyReviewLink ? item(REVIEW_ACTIONS.copyReviewLink, 'Copy review link', Icon(h, 'Link', Link)) : null,
  ]
}

// The port of `DiffHeaderBar`. Draw it as `DiffHeaderBar(h, { props: {...}, onEmit: { RequestedDiffStyle: ({ style }) => msg, ... } })`.
// The comparison menu, the review actions menu and its tooltip are owners whose closures nest, so the one element that holds the controls sits inside all three.
// `ResetReviewDialog` returns focus to the element labelled "More review actions" (found in the document, the kit has no ref to read from a function).
export const DiffHeaderBar = DiffHeaderBarDef.make({
  init: () => ({ resetConfirmOpen: false }),
  update: {
    ToggledDiffStyle: ($, { style }) => $.emit(DiffHeaderBarEvents.RequestedDiffStyle({ style })),
    PickedReviewScope: ($, { hideReviewed }) => $.emit(DiffHeaderBarEvents.RequestedHideReviewed({ hideReviewed })),
    PickedFileSort: ($, { sort }) => $.emit(DiffHeaderBarEvents.RequestedFileSort({ sort })),
    PickedComparison: ($, { comparison }) => $.emit(DiffHeaderBarEvents.RequestedComparison({ comparison })),
    PickedReviewAction: ($, { value }) => {
      if (value === REVIEW_ACTIONS.reset) {
        return $.evolve({ resetConfirmOpen: true })
      }
      const event = reviewActionEvent(value)
      return event === undefined ? $.model : $.emit(event)
    },
    PickedDeliveryMode: ($, { mode }) => $.emit(DiffHeaderBarEvents.RequestedDeliveryMode({ mode })),
    ClickedDeliverComments: ($, { mode }) => $.emit(DiffHeaderBarEvents.RequestedDeliverComments({ mode })),
    ClickedCopyComments: ($) => $.emit(DiffHeaderBarEvents.RequestedCopyComments()),
    ClickedResolveSentComments: ($) => $.emit(DiffHeaderBarEvents.RequestedResolveSentComments()),
    ClickedToggleCommentsPanel: ($) => $.emit(DiffHeaderBarEvents.RequestedToggleCommentsPanel()),
    ClickedToggleFullscreen: ($) => $.emit(DiffHeaderBarEvents.RequestedToggleFullscreen()),
    ClickedClose: ($) => $.emit(DiffHeaderBarEvents.RequestedClose()),
    ConfirmedResetReview: ($) => $.emit(DiffHeaderBarEvents.RequestedResetReview()),
    RequestedCloseResetDialog: ($) => $.evolve({ resetConfirmOpen: false }),
  },
  view: (h, model) => {
    const props = h.props
    const {
      diffStyle,
      reviewedCount,
      totalCount,
      fileSort,
      comparison,
      deliveryCapability,
      canCopyReviewLink = false,
    } = props
    const splitViewFits = props.splitViewFits ?? true
    const openCommentCount = props.openCommentCount ?? 0
    const deliveryMode = props.deliveryMode ?? 'send-and-resolve'
    const deliveryPending = props.deliveryPending ?? false
    const commentsPanelOpen = props.commentsPanelOpen ?? false
    const isFullscreen = props.isFullscreen ?? false
    const hasReviewActions = props.hasReviewActions ?? false
    const actionEntries = reviewActionEntries(props)
    const hasReviewMenu = hasReviewActions || canCopyReviewLink

    const delivery = () => {
      if (openCommentCount > 0 && deliveryCapability?.kind === 'copy' && props.canCopyComments) {
        return BulkDeliveryControl(h, {
          key: 'delivery',
          capability: deliveryCapability,
          mode: deliveryMode,
          count: openCommentCount,
          pending: deliveryPending,
          error: props.deliveryError,
          onCopy: () => DiffHeaderBarMessage.ClickedCopyComments(),
          isNarrow: true,
          showShortcut: false,
        })
      }
      if (
        openCommentCount > 0 &&
        deliveryCapability &&
        deliveryCapability.kind !== 'copy' &&
        props.canDeliverComments &&
        props.canChangeDeliveryMode
      ) {
        return BulkDeliveryControl(h, {
          key: 'delivery',
          capability: deliveryCapability,
          mode: deliveryMode,
          count: openCommentCount,
          pending: deliveryPending,
          error: props.deliveryError,
          onDeliver: (mode) => DiffHeaderBarMessage.ClickedDeliverComments({ mode }),
          onModeChange: (mode) => DiffHeaderBarMessage.PickedDeliveryMode({ mode }),
          onResolveSentComments: props.canResolveSentComments
            ? () => DiffHeaderBarMessage.ClickedResolveSentComments()
            : null,
          isNarrow: true,
          showShortcut: false,
        })
      }
      if (openCommentCount > 0) {
        return h.span
          .class('whitespace-nowrap text-xs text-muted-foreground')
          .children(`${openCommentCount} open ${openCommentCount === 1 ? 'comment' : 'comments'}`)
      }
      return null
    }

    return h
      .header.class(
        '@container flex h-auto min-h-9 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border px-3 py-1 font-mono',
      )
      .children(
        h.span
          .class('shrink-0 text-sm font-medium text-foreground @max-[24rem]:hidden')
          .children('Task Changes'),
        ReviewScopeControl(h, {
          hideReviewed: props.hideReviewed,
          totalCount,
          toReviewCount: totalCount - reviewedCount,
          onHideReviewedChange: (hideReviewed) => DiffHeaderBarMessage.PickedReviewScope({ hideReviewed }),
          class: 'h-8 shrink-0 gap-0',
        }),
        fileSort
          ? DiffFileSortToggle(h, {
              sort: fileSort,
              onSortChange: (sort) => DiffHeaderBarMessage.PickedFileSort({ sort }),
              class: 'h-7 shrink-0 gap-1 px-1.5',
            })
          : null,
        ReviewProgress(h, {
          class: 'min-w-16 flex-1 @max-[26rem]:hidden',
          reviewed: props.reviewedLines,
          total: props.totalLines,
        }),
        Tooltip(h, {
          props: {},
          view: (tooltip) =>
            DropdownMenu(h, {
              key: 'review-actions',
              props: { items: actionEntries, align: 'end' },
              onEmit: {
                RequestedOpen: () => undefined,
                RequestedClose: () => undefined,
                Picked: ({ value }) => DiffHeaderBarMessage.PickedReviewAction({ value }),
              },
              view: (reviewMenu) =>
                DropdownMenu(h, {
                  key: 'comparison',
                  props: diffComparisonMenuProps(comparison ?? 'since-last-review'),
                  onEmit: {
                    RequestedOpen: () => undefined,
                    RequestedClose: () => undefined,
                    Picked: ({ value }) =>
                      isDiffComparison(value) ? DiffHeaderBarMessage.PickedComparison({ comparison: value }) : undefined,
                  },
                  view: (comparisonMenu) =>
                    h.div
                      .class('ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1')
                      .children(
                        h.span
                          .class('mr-2 whitespace-nowrap text-sm font-medium text-foreground')
                          .children(
                            `${reviewedCount} / ${totalCount}`,
                            h.span.class('@max-[30rem]:hidden').children(' reviewed'),
                          ),
                        delivery(),
                        props.canToggleCommentsPanel
                          ? Button(h, { variant: 'ghost', size: 'icon', class: 'size-8' })
                              .attrs({
                                'aria-pressed': String(commentsPanelOpen),
                                'aria-label': commentsPanelOpen ? 'Hide comments panel' : 'Show comments panel',
                                title: commentsPanelOpen ? 'Hide comments panel' : 'Show comments panel',
                              })
                              .on('click', DiffHeaderBarMessage.ClickedToggleCommentsPanel())
                              .children(Icon(h, 'MessageSquareText', MessageSquareText, { class: 'size-4' }))
                          : null,
                        comparison ? DiffComparisonMenuParts(h, comparisonMenu, { comparison }) : null,
                        DiffViewToggle(h, {
                          isSplitView: diffStyle === 'split',
                          unavailableTitle: splitViewFits ? undefined : 'Widen the panel to use split view',
                          onToggle: DiffHeaderBarMessage.ToggledDiffStyle({
                            style: diffStyle === 'split' ? 'unified' : 'split',
                          }),
                        }),
                        hasReviewMenu
                          ? [
                              DropdownMenuContent(h, reviewMenu, {
                                class: 'w-56',
                                children: reviewMenuChildren(h, reviewMenu, props, actionEntries),
                              }),
                              TooltipTrigger(
                                tooltip,
                                DropdownMenuTrigger(
                                  reviewMenu,
                                  Button(h, { variant: 'ghost', size: 'icon', class: 'size-8' }).attrs({
                                    'aria-label': 'More review actions',
                                    title: 'More review actions',
                                  }),
                                ),
                              ).children(
                                Icon(h, 'Ellipsis', Ellipsis, { class: 'size-4' }),
                                TooltipContent(h, tooltip, { children: ['More review actions'] }),
                              ),
                            ]
                          : null,
                        hasReviewActions
                          ? ResetReviewDialog(h, {
                              props: { open: model.resetConfirmOpen, returnFocus: reviewActionsTrigger },
                              onEmit: {
                                Confirmed: () => DiffHeaderBarMessage.ConfirmedResetReview(),
                                RequestedClose: () => DiffHeaderBarMessage.RequestedCloseResetDialog(),
                              },
                            })
                          : null,
                        props.canToggleFullscreen
                          ? Button(h, { variant: 'ghost', size: 'icon', class: 'size-8' })
                              .attrs({
                                'aria-label': isFullscreen ? 'Restore task changes' : 'Open task changes in fullscreen',
                                title: isFullscreen ? 'Exit fullscreen (F)' : 'Open fullscreen',
                              })
                              .on('click', DiffHeaderBarMessage.ClickedToggleFullscreen())
                              .children(
                                isFullscreen
                                  ? Icon(h, 'Minimize2', Minimize2, { class: 'size-4' })
                                  : Icon(h, 'Maximize2', Maximize2, { class: 'size-4' }),
                              )
                          : null,
                        isFullscreen
                          ? null
                          : Button(h, { variant: 'ghost', size: 'icon', class: 'size-8' })
                              .attrs({ 'aria-label': 'Close task changes', title: 'Close task changes' })
                              .on('click', DiffHeaderBarMessage.ClickedClose())
                              .children(Icon(h, 'X', X, { class: 'size-4' })),
                      ),
                }),
            }),
        }),
      )
  },
})

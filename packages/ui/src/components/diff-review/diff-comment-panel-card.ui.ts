import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { areOptionsEqual, DIFFS_TAG_NAME, FileDiff, getSingularPatch } from '@pierre/diffs'
import { Effect, Schema, Stream } from 'effect'
import { CircleCheck, FileSymlink } from 'lucide'

import { bridgeStream, readBridge } from '../../effect-ui/bridge'
import { Icon } from '../../effect-ui/icon'
import { opaque } from '../../effect-ui/opaque'
import { ThemeBridge } from '../../effect-ui/theme-bridge'
import type { DiffCommentExcerpt } from '../../lib/diff-review/diff-comment-excerpt'
import type { ProjectedDiffThread } from '../../lib/diff-review/project-diff-comments'
import { DIFF_SHIKI_DARK, themeToShiki } from '../../lib/shiki-theme-mapping'
import { cn } from '../../lib/utils'
import { Badge } from '../badge.ui'
import { Button } from '../button.ui'
import { diffLayoutUnsafeCSS, diffThemeStyleOverrides } from '../conversation-stream/diff-style-overrides'
import type { Theme } from '../theme-provider.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip.ui'
import { DiffCommentThread, DiffCommentThreadProps } from './diff-comment-thread.ui'

const themeStyle = Object.entries(diffThemeStyleOverrides)
  .map(([name, value]) => `${name}: ${String(value)}`)
  .join('; ')

function getAnchorLineLabel(thread: ProjectedDiffThread): string | null {
  const anchor = thread.root.anchor_json
  if (!anchor) {
    return null
  }
  if (anchor.start.side === anchor.end.side && anchor.start.line === anchor.end.line) {
    return `Line ${anchor.end.line}`
  }
  return `Lines ${anchor.start.line}–${anchor.end.line}`
}

// Matches the review stack's surface without its per-file borders — the card
// already draws those. Everything sits on --terminal-bg; only the syntax tokens
// come from the GitHub Shiki theme, so the excerpt reads as one theme with the
// main diff. See code-view-stack's REVIEW_STACK_UNSAFE_CSS.
const EXCERPT_UNSAFE_CSS = `${diffLayoutUnsafeCSS}
	:host {
		--diffs-line-height: 22px;
		--diffs-bg: var(--terminal-bg);
		--diffs-dark-bg: var(--terminal-bg);
		--diffs-light-bg: var(--terminal-bg);
	}
	[data-separator],
	[data-separator-content],
	[data-separator-wrapper] {
		background: var(--terminal-bg) !important;
	}
	[data-code] span {
		font-style: normal !important;
	}
`

const shikiThemeOf = (bridged: { readonly theme: Theme } | undefined): string =>
  (bridged === undefined ? undefined : themeToShiki[bridged.theme]) ?? DIFF_SHIKI_DARK

const isParseable = (patch: string): boolean => {
  try {
    getSingularPatch(patch)
    return true
  } catch {
    return false
  }
}

// Pierre's `FileDiff` on the host node, as the React `FileDiff` drove it: hydrate once, then `setOptions` and `render` on each change, forcing a re-render only when the options differ.
// Parse the synthetic single-file excerpt with Pierre's own parser so `FileDiff` gets a real FileDiffMetadata that keeps the anchored line numbers.
// There is no worker pool: the pool belongs to the app shell, so the excerpt tokenizes on the main thread here.
const DrawExcerpt = Mount.makeStream(
  'UiDrawDiffCommentExcerpt',
  { args: { patch: Schema.String, excerptKey: Schema.String, theme: Schema.String } },
  (node: unknown, _args, changes) =>
    Stream.callback<Component.Noop>(
      Effect.fnUntraced(function* () {
        let instance: FileDiff | undefined
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            instance?.cleanUp()
            instance = undefined
          }),
        )
        yield* Stream.runForEach(changes, ({ patch, excerptKey, theme }) =>
          Effect.sync(() => {
            if (!(node instanceof HTMLElement) || !isParseable(patch)) {
              return
            }
            const fileDiff = { ...getSingularPatch(patch), cacheKey: `diff-comment-excerpt:${excerptKey}` }
            const options = {
              theme,
              diffStyle: 'unified',
              diffIndicators: 'classic',
              // Match the main diff's intraline word emphasis and upright type.
              lineDiffType: 'word-alt',
              overflow: 'wrap',
              disableFileHeader: true,
              unsafeCSS: EXCERPT_UNSAFE_CSS,
            } as const
            if (instance === undefined) {
              instance = new FileDiff(options, undefined, true)
              instance.hydrate({ fileDiff, fileContainer: node, lineAnnotations: undefined, prerenderedHTML: undefined })
            }
            const forceRender = !areOptionsEqual(instance.options, options)
            instance.setOptions(options)
            instance.render({ forceRender, fileDiff, lineAnnotations: undefined })
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

const DeliveryMode = Schema.Literals(['send', 'send-and-resolve'])

// The thread's own props (the card hands them on), plus the excerpt and whether a jump handler was given.
export const DiffCommentPanelCardProps = Schema.Struct({
  ...DiffCommentThreadProps.fields,
  excerpt: Schema.optional(opaque<DiffCommentExcerpt>()),
  canJump: Schema.optional(Schema.Boolean),
})

export const DiffCommentPanelCardEvents = UiSchema.TaggedEnum({
  RequestedJump: {},
  RequestedCopyLink: { rootCommentId: Schema.String },
  RequestedDelete: { commentId: Schema.String },
  RequestedResolve: { commentId: Schema.String, isResolved: Schema.Boolean },
  RequestedDeliver: { rootCommentId: Schema.String, mode: DeliveryMode },
  RequestedDeliveryModeChange: { mode: DeliveryMode },
})

const DiffCommentPanelCardMessage = UiSchema.TaggedEnum({
  ChangedShikiTheme: { shikiTheme: Schema.String },
  ClickedJump: {},
  ClickedResolve: {},
  ForwardedCopyLink: { rootCommentId: Schema.String },
  ForwardedDelete: { commentId: Schema.String },
  ForwardedResolve: { commentId: Schema.String, isResolved: Schema.Boolean },
  ForwardedDeliver: { rootCommentId: Schema.String, mode: DeliveryMode },
  ForwardedDeliveryModeChange: { mode: DeliveryMode },
})

type Msg = typeof DiffCommentPanelCardMessage.Type

const excerptView = (
  h: Html.H<Msg>,
  input: { readonly excerpt: DiffCommentExcerpt; readonly excerptKey: string; readonly shikiTheme: string },
) => {
  const { excerpt } = input
  if (!isParseable(excerpt.patch)) {
    return null
  }
  return h.div
    .class('w-full overflow-x-auto border-b border-border bg-[var(--terminal-bg)] text-xs')
    .children(
      excerpt.hiddenLineCount > 0
        ? h.div
            .class('px-2 py-0.5 text-[10px] text-muted-foreground')
            .children(`… ${excerpt.hiddenLineCount} more ${excerpt.hiddenLineCount === 1 ? 'line' : 'lines'}`)
        : null,
      h
        .el(DIFFS_TAG_NAME)
        .attr('style', themeStyle)
        .onMount(DrawExcerpt({ patch: excerpt.patch, excerptKey: input.excerptKey, theme: input.shikiTheme })),
    )
}

/**
 * The port of `DiffCommentPanelCard`: one thread in the fullscreen review's comments panel, an anchor header
 * (file, lines, jump + resolve controls), the anchored diff excerpt when the original patch is still available,
 * and the shared `DiffCommentThread` body.
 * Draw it as `DiffCommentPanelCard(h, { key: thread.root.id, props: { thread, excerpt?, canJump?, class?, ...the thread's props }, onEmit })`.
 * `canJump` stands for React's `onJumpToThread` (the event is `RequestedJump`); the other events are the thread's.
 */
export const DiffCommentPanelCard = Html.component({
  name: 'UiDiffCommentPanelCard',
  props: DiffCommentPanelCardProps,
  model: Schema.Struct({ shikiTheme: Schema.String }),
  message: DiffCommentPanelCardMessage,
  events: DiffCommentPanelCardEvents,
}).make({
  init: () => ({ shikiTheme: shikiThemeOf(readBridge(ThemeBridge)) }),
  update: {
    ChangedShikiTheme: ($, { shikiTheme }) => $.evolve({ shikiTheme }),
    ClickedJump: ($) => ($.props.canJump === true ? $.emit(DiffCommentPanelCardEvents.RequestedJump()) : $.model),
    ClickedResolve: ($) =>
      $.emit(
        DiffCommentPanelCardEvents.RequestedResolve({
          commentId: $.props.thread.root.id,
          isResolved: !$.props.thread.root.is_resolved,
        }),
      ),
    ForwardedCopyLink: ($, { rootCommentId }) => $.emit(DiffCommentPanelCardEvents.RequestedCopyLink({ rootCommentId })),
    ForwardedDelete: ($, { commentId }) => $.emit(DiffCommentPanelCardEvents.RequestedDelete({ commentId })),
    ForwardedResolve: ($, { commentId, isResolved }) =>
      $.emit(DiffCommentPanelCardEvents.RequestedResolve({ commentId, isResolved })),
    ForwardedDeliver: ($, { rootCommentId, mode }) =>
      $.emit(DiffCommentPanelCardEvents.RequestedDeliver({ rootCommentId, mode })),
    ForwardedDeliveryModeChange: ($, { mode }) =>
      $.emit(DiffCommentPanelCardEvents.RequestedDeliveryModeChange({ mode })),
  },
  subscriptions: () => [
    Subscription.make(
      'theme',
      bridgeStream(ThemeBridge).pipe(
        Stream.map((bridged) => DiffCommentPanelCardMessage.ChangedShikiTheme({ shikiTheme: shikiThemeOf(bridged) })),
      ),
    ),
  ],
  view: (h, model) => {
    const { excerpt, canJump, class: className, ...threadProps } = h.props
    const { thread } = threadProps
    const anchor = thread.root.anchor_json
    const placement = thread.placement
    const outdated =
      placement.status === 'outdated-inline' ||
      placement.status === 'outdated-file' ||
      placement.status === 'file-missing'
    const location = anchor
      ? `${anchor.repoId}/${anchor.path}`
      : placement.status === 'file-missing'
        ? `${placement.repoId}/${placement.path}`
        : null
    const lineLabel = getAnchorLineLabel(thread)
    const jump = canJump === true
    const resolved = thread.root.is_resolved
    const canResolve = threadProps.canResolve === true

    const jumpButton = () =>
      Tooltip(h, {
        key: 'jump',
        props: {},
        view: (tooltip) =>
          TooltipTrigger(
            tooltip,
            Button(h, { type: 'button', variant: 'ghost', size: 'icon', class: 'size-6 shrink-0' })
              .on('click', DiffCommentPanelCardMessage.ClickedJump())
              .attr('aria-label', 'Jump to the comment in the diff'),
          ).children(
            Icon(h, 'FileSymlink', FileSymlink, { class: 'size-3.5' }),
            TooltipContent(h, tooltip, { children: ['Jump to the comment in the diff'] }),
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
              .on('click', DiffCommentPanelCardMessage.ClickedResolve())
              .attr('aria-label', resolved ? 'Reopen thread' : 'Resolve thread'),
          ).children(
            Icon(h, 'CircleCheck', CircleCheck, { class: 'size-4' }),
            TooltipContent(h, tooltip, { children: [resolved ? 'Reopen thread' : 'Resolve thread'] }),
          ),
      })

    return h.section
      .attrs({
        'data-diff-comment-panel-root-id': thread.root.id,
        'aria-label': location ? `Comment thread on ${location}` : 'Comment thread',
        tabindex: '-1',
      })
      .class(
        cn(
          'shrink-0 overflow-hidden border border-border bg-card outline-none focus:border-[var(--terminal-warning)] focus-within:border-[var(--terminal-warning)]',
          className,
        ),
      )
      .children(
        h.div
          .class('flex items-center gap-1.5 border-b border-border bg-muted/40 py-2 pl-3 pr-2')
          .children(
            location
              ? h.button
                  .attrs({ type: 'button', title: location })
                  .disabled(!jump)
                  .class(
                    'min-w-0 flex-1 truncate text-left font-mono text-xs text-foreground [direction:rtl] hover:underline disabled:no-underline',
                  )
                  .on('click', DiffCommentPanelCardMessage.ClickedJump())
                  .children(h.bdi.class('[direction:ltr]').children(location))
              : h.span.class('min-w-0 flex-1'),
            lineLabel ? h.span.class('shrink-0 text-xs text-muted-foreground').children(lineLabel) : null,
            outdated
              ? Badge(h, {
                  variant: 'outline',
                  class:
                    'shrink-0 border-[var(--terminal-warning)]/50 text-[10px] uppercase text-[var(--terminal-warning)]',
                }).children('Outdated')
              : null,
            jump ? jumpButton() : null,
            canResolve ? resolveButton() : null,
          ),
        excerpt ? excerptView(h, { excerpt, excerptKey: thread.root.id, shikiTheme: model.shikiTheme }) : null,
        DiffCommentThread(h, {
          key: 'thread',
          props: { ...threadProps, class: 'm-0 rounded-none border-0', showReplyShortcut: false },
          onEmit: {
            RequestedCopyLink: ({ rootCommentId }) => DiffCommentPanelCardMessage.ForwardedCopyLink({ rootCommentId }),
            RequestedDelete: ({ commentId }) => DiffCommentPanelCardMessage.ForwardedDelete({ commentId }),
            RequestedResolve: ({ commentId, isResolved }) =>
              DiffCommentPanelCardMessage.ForwardedResolve({ commentId, isResolved }),
            RequestedDeliver: ({ rootCommentId, mode }) =>
              DiffCommentPanelCardMessage.ForwardedDeliver({ rootCommentId, mode }),
            RequestedDeliveryModeChange: ({ mode }) => DiffCommentPanelCardMessage.ForwardedDeliveryModeChange({ mode }),
          },
        }),
      )
  },
})

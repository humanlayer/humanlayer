import { Mount } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import type { ArtifactTracePort } from '../trace/artifact-side-panel-trace'
import type { ArtifactOutlinePreference, ArtifactOutlinePreferencePort, ArtifactReadingSurface } from './types'

export const OUTLINE_DEFAULT_CLOSED_WIDTH_PX = 500
export const COMMENT_RAIL_AUTO_COLLAPSE_WIDTH_PX = 480

export interface PanelVisibilityState {
  presentation: ArtifactReadingSurface | undefined
  width: number | null
  outlinePreference: ArtifactOutlinePreference
  commentRailOpen: boolean
}

export type PanelVisibilityAction =
  | { type: 'measure'; width: number; activeInteraction: boolean }
  | { type: 'presentation'; presentation: ArtifactReadingSurface | undefined; preference?: ArtifactOutlinePreference }
  | { type: 'set-outline-preference'; preference: ArtifactOutlinePreference }
  | { type: 'set-comment-rail'; open: boolean }

export function reducePanelVisibility(state: PanelVisibilityState, action: PanelVisibilityAction): PanelVisibilityState {
  switch (action.type) {
    case 'presentation':
      return {
        ...state,
        presentation: action.presentation,
        outlinePreference: action.preference ?? state.outlinePreference,
      }
    case 'measure': {
      const wasRailNarrow = state.width !== null && state.width <= COMMENT_RAIL_AUTO_COLLAPSE_WIDTH_PX
      const railNarrow = action.width <= COMMENT_RAIL_AUTO_COLLAPSE_WIDTH_PX
      return {
        ...state,
        width: action.width,
        commentRailOpen:
          railNarrow && !wasRailNarrow && !action.activeInteraction ? false : state.commentRailOpen,
      }
    }
    case 'set-outline-preference':
      return { ...state, outlinePreference: action.preference }
    case 'set-comment-rail':
      return { ...state, commentRailOpen: action.open }
  }
}

// The port of `useArtifactPanelVisibility`. Its state is a `PanelVisibilityState` in the owner's Model, advanced with
// `reducePanelVisibility` (one reducer): 'measure' from `ObserveViewerContainer`, 'set-comment-rail'
// for `setCommentRailOpen`/`toggleCommentRail`, 'set-outline-preference' for `toggleOutline` (then call
// `outlinePreference.setPreference` in a Command). `focusViewer` is `Html.ref` on the container plus a focus command.

export const initialPanelVisibility = (input: {
  readonly presentation?: ArtifactReadingSurface | undefined
  readonly outlinePreference?: ArtifactOutlinePreferencePort | undefined
  readonly commentRailDefaultOpen?: boolean | undefined
}): PanelVisibilityState => ({
  presentation: input.presentation,
  width: null,
  outlinePreference: input.outlinePreference?.preference ?? 'auto',
  commentRailOpen: input.commentRailDefaultOpen ?? true,
})

// Entry preserves the current interaction; return restores the sidebar's persisted choice rather than leaking a fullscreen-only outline toggle. Run it where the hook ran its render-phase dispatch: when the `presentation` prop changes.
export const withPanelPresentation = (
  state: PanelVisibilityState,
  presentation: ArtifactReadingSurface | undefined,
  outlinePreference: ArtifactOutlinePreferencePort | undefined,
): PanelVisibilityState =>
  state.presentation === presentation
    ? state
    : reducePanelVisibility(state, {
        type: 'presentation',
        presentation,
        preference: presentation === 'sidebar' ? (outlinePreference?.preference ?? 'auto') : undefined,
      })

export const isOutlineOpen = (state: PanelVisibilityState): boolean =>
  state.outlinePreference === 'open' ||
  (state.outlinePreference === 'auto' && (state.width === null || state.width >= OUTLINE_DEFAULT_CLOSED_WIDTH_PX))

export const nextOutlinePreference = (state: PanelVisibilityState): ArtifactOutlinePreference =>
  isOutlineOpen(state) ? 'closed' : 'open'

// Explicit close and responsive narrowing may never unmount a live draft.
export const isCommentRailOpen = (state: PanelVisibilityState, activeInteraction: boolean): boolean =>
  state.commentRailOpen || activeInteraction

export interface ViewerContainerMeasure {
  readonly width: number
  readonly activeInteraction: boolean
}

interface ObserverArgs {
  readonly activeInteraction: boolean
  readonly outlinePreference: ArtifactOutlinePreference
  readonly trace: ArtifactTracePort | undefined
  readonly traceInstanceId: string | undefined
}

interface ContainerObserver {
  readonly update: (args: ObserverArgs) => void
  readonly dispose: () => void
}

// The hook's attach callback: it re-attached whenever `activeInteraction` changed, which measures again.
function observeViewerContainer(
  node: HTMLElement,
  first: ObserverArgs,
  emit: (measure: ViewerContainerMeasure) => void,
): ContainerObserver {
  let args = first
  let committedInteraction = first.activeInteraction
  let width: number | null = null
  let observer: ResizeObserver | null = null

  const measure = (next: number) => {
    const interactionActive =
      committedInteraction || node.querySelector('[data-artifact-comment-editing="true"]') != null
    const wasNarrow = width === null ? null : width < OUTLINE_DEFAULT_CLOSED_WIDTH_PX
    const narrow = next < OUTLINE_DEFAULT_CLOSED_WIDTH_PX
    const wasRailNarrow = width === null ? null : width <= COMMENT_RAIL_AUTO_COLLAPSE_WIDTH_PX
    const railNarrow = next <= COMMENT_RAIL_AUTO_COLLAPSE_WIDTH_PX
    width = next
    args.trace?.record('responsive-width', {
      instanceId: args.traceInstanceId,
      width: Math.round(next),
      wasNarrow,
      narrow,
      closedPanels:
        (args.outlinePreference === 'auto' && narrow && wasNarrow !== true) ||
        (railNarrow && wasRailNarrow !== true && !interactionActive),
    })
    emit({ width: next, activeInteraction: interactionActive })
  }

  const detach = () => {
    observer?.disconnect()
    observer = null
  }

  const attach = () => {
    args.trace?.record('viewer-container-ref', { instanceId: args.traceInstanceId, attached: true })
    node.tabIndex = -1
    width = null
    measure(node.getBoundingClientRect().width)
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) {
        measure(entry.contentRect.width)
      }
    })
    observer.observe(node)
  }

  attach()

  return {
    update: (next) => {
      const reattach = next.activeInteraction !== committedInteraction
      args = next
      if (reattach) {
        detach()
        committedInteraction = next.activeInteraction
        attach()
      }
    },
    dispose: detach,
  }
}

// Put on the viewer container: focusable (tabindex -1), and reports its width on mount, on resize and when `activeInteraction` changes. Map each report to `reducePanelVisibility(state, { type: 'measure', ...report })`.
export const ObserveViewerContainer = Mount.makeStream(
  'ObserveViewerContainer',
  {
    args: {
      activeInteraction: Schema.Boolean,
      outlinePreference: Schema.Literals(['auto', 'open', 'closed']),
      trace: opaque<ArtifactTracePort | undefined>(),
      traceInstanceId: Schema.UndefinedOr(Schema.String),
    },
  },
  (node: HTMLElement, args, changes) =>
    Stream.callback<ViewerContainerMeasure>(
      Effect.fnUntraced(function* (queue) {
        const container = yield* Effect.acquireRelease(
          Effect.sync(() => observeViewerContainer(node, args, (report) => Queue.offerUnsafe(queue, report))),
          (held) => Effect.sync(held.dispose),
        )
        yield* Stream.runForEach(changes, (next) => Effect.sync(() => container.update(next))).pipe(Effect.forkScoped)
      }),
    ),
)

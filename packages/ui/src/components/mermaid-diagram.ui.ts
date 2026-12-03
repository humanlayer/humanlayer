import { Mount, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Expand } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'
import { Button } from './button.ui'
import { Dialog, DialogContent } from './dialog.ui'

// Resolved theme variables cached per data-theme value. The first
// getComputedStyle().getPropertyValue() after a DOM mutation flushes a full-document
// style recalculation — profiled as the single most expensive read on the session
// page (it runs right after `innerHTML = svg`). Reading the data-theme attribute is
// free, and it is the only input that changes these values (the component's
// MutationObserver watches the same attribute).
let cachedThemeVariables: Record<string, string> | null = null
let cachedThemeAttr: string | null = null

/**
 * Read computed CSS variable values from the document root and map to mermaid themeVariables.
 * Mermaid does not support CSS variables directly, so we resolve them at render time.
 * Uses theme: 'base' with themeVariables to override all colors.
 * ref: https://mermaid.js.org/config/theming.html#theme-variables-reference-table
 */
export function getThemeVariables(): Record<string, string> {
  const themeAttr = document.documentElement.getAttribute('data-theme') ?? ''
  if (cachedThemeVariables && cachedThemeAttr === themeAttr) {
    return cachedThemeVariables
  }
  const style = getComputedStyle(document.documentElement)
  const get = (name: string) => style.getPropertyValue(name).trim()

  const bg = get('--terminal-bg') || '#002b36'
  const bgAlt = get('--terminal-bg-alt') || '#073642'
  const fg = get('--terminal-fg') || '#839496'
  const fgDim = get('--terminal-fg-dim') || '#586e75'
  const accent = get('--terminal-accent') || '#268bd2'
  const border = get('--terminal-border') || '#586e75'

  cachedThemeAttr = themeAttr
  cachedThemeVariables = {
    background: 'transparent',
    primaryColor: bgAlt,
    primaryTextColor: fg,
    primaryBorderColor: accent,
    secondaryColor: bg,
    secondaryTextColor: fg,
    secondaryBorderColor: border,
    tertiaryColor: bgAlt,
    tertiaryTextColor: fg,
    tertiaryBorderColor: border,
    lineColor: fgDim,
    textColor: fg,
    clusterBkg: bgAlt,
    clusterBorder: accent,
    titleColor: fg,
    nodeTextColor: fg,
    // Use sans-serif so mermaid's font-width estimation is accurate for foreignObject sizing
    fontFamily:
      'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: '14px',
    nodeBorder: '1px',
    nodeRadius: '0px',
    // ER diagram contrast: make attribute rows use dark bg with light text
    attributeBackgroundColorEven: bgAlt,
    attributeBackgroundColorOdd: bg,
  }
  return cachedThemeVariables
}

/**
 * Post-render fix: directly set fill/stroke on SVG elements that mermaid renders
 * with light/white backgrounds. Using DOM attributes beats mermaid's scoped CSS.
 */
export function fixDarkModeContrast(svgEl: SVGElement) {
  const vars = getThemeVariables()
  const bg = vars.secondaryColor
  const bgAlt = vars.primaryColor
  const border = vars.secondaryBorderColor
  const accent = vars.primaryBorderColor

  const setFill = (el: Element, fill: string, stroke?: string) => {
    el.setAttribute('fill', fill)
    if (stroke) el.setAttribute('stroke', stroke)
  }

  // Read phase before write phase: each getComputedStyle read after an attribute write
  // forces a style recalc of the document, so interleaving reads and writes cost one
  // recalc per element (measured at ~4ms each in WKWebView on a large page).
  const rects = Array.from(svgEl.querySelectorAll('rect'))
  const rectFills = rects.map((rect) => getComputedStyle(rect).fill)

  // All rects: find light-colored ones and darken them
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i]!
    const fill = rectFills[i]!
    // Match white, near-white, or light gray fills
    if (isLightFill(fill)) {
      const cls = rect.getAttribute('class') || ''
      const parentCls = rect.parentElement?.getAttribute('class') || ''
      // Gantt section rows
      if (cls.includes('section')) {
        setFill(rect, bg ?? '')
      }
      // ER attribute rows
      else if (cls.includes('row-rect')) {
        setFill(rect, (cls.includes('even') ? bgAlt : bg) ?? '')
      }
      // Sequence actor boxes
      else if (cls.includes('actor')) {
        setFill(rect, bgAlt ?? '', accent ?? '')
      }
      // Sequence activation bars
      else if (cls.includes('activation')) {
        setFill(rect, bgAlt ?? '', border ?? '')
      }
      // Sequence loop/alt label boxes
      else if (cls.includes('labelBox')) {
        setFill(rect, bgAlt ?? '', accent ?? '')
      }
      // State diagram composite/cluster backgrounds
      else if (
        cls.includes('composit') ||
        parentCls.includes('stateGroup') ||
        parentCls.includes('statediagram-cluster') ||
        rect.closest('.statediagram-cluster')
      ) {
        setFill(rect, bgAlt ?? '', border ?? '')
      }
      // Class diagram boxes
      else if (rect.closest('.classGroup')) {
        setFill(rect, bgAlt ?? '', accent ?? '')
      }
      // Journey section backgrounds
      else if (cls.includes('section') || rect.closest('.section')) {
        setFill(rect, bg ?? '')
      }
      // Generic fallback: darken any remaining light rects
      else {
        setFill(rect, bgAlt ?? '', border ?? '')
      }
    }
  }

  // Fix light-colored lines/paths (same read-then-write split as the rects above)
  const lines = Array.from(svgEl.querySelectorAll('line'))
  const lineStrokes = lines.map((line) => getComputedStyle(line).stroke)
  for (let i = 0; i < lines.length; i++) {
    if (isLightFill(lineStrokes[i]!)) {
      lines[i]!.setAttribute('stroke', border ?? '')
    }
  }
}

/** Check if a computed CSS color value is "light" (high luminance) */
function isLightFill(cssColor: string): boolean {
  const m = cssColor.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/)
  if (!m) return false
  const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])]
  // Relative luminance approximation
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return lum > 0.55
}

// Rendered-diagram cache keyed by theme + source. mermaid.render plus the post-render
// fix-ups cost hundreds of ms per diagram (text measurement, style recalcs), and the
// component remounts every time a virtualized row scrolls back into view or the user
// revisits a session — the cached innerHTML replays the final DOM state for free.
// Insertion-ordered Map doubles as an eviction queue.
export const renderedSvgCache = new Map<string, string>()
export const RENDERED_SVG_CACHE_MAX = 100

type RenderResult =
  | { readonly kind: 'started' }
  | { readonly kind: 'finished' }
  | { readonly kind: 'failed'; readonly message: string; readonly key: string }

const cacheKeyOf = (dataTheme: string, code: string) => `${dataTheme}\0${code}`

const currentDataTheme = () =>
  typeof document !== 'undefined' ? (document.documentElement.getAttribute('data-theme') ?? '') : ''

// The React effect's `renderDiagram`, for one (code, theme): it cleans up when the stream ends, as the effect's cleanup did.
// The render id is a uuid, so it cannot collide with the ids the React component's own counter hands out.
const renderDiagram = (node: HTMLElement, code: string, dataTheme: string): Stream.Stream<RenderResult> =>
  Stream.callback<RenderResult>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        let cancelled = false
        const renderId = `mermaid-ui-${crypto.randomUUID()}`
        const cacheKey = cacheKeyOf(dataTheme, code)
        const send = (result: RenderResult) => {
          Queue.offerUnsafe(queue, result)
        }

        const run = async () => {
          const cached = renderedSvgCache.get(cacheKey)
          if (cached !== undefined) {
            node.innerHTML = cached
            send({ kind: 'finished' })
            return
          }

          send({ kind: 'started' })

          try {
            // Lazy-load mermaid (~800kb) only when a diagram is actually rendered.
            const mermaid = (await import('mermaid')).default

            mermaid.initialize({
              startOnLoad: false,
              suppressErrorRendering: true,
              theme: 'base',
              themeVariables: getThemeVariables(),
              // Use SVG text instead of foreignObject for accurate node sizing
              htmlLabels: false,
              flowchart: { curve: 'basis', wrappingWidth: 300, padding: 15 },
              sequence: { boxMargin: 4 },
              state: { padding: 12, fontSizeFactor: 7 },
              er: { minEntityWidth: 200, entityPadding: 20 },
              securityLevel: 'strict',
            })

            const { svg, bindFunctions } = await mermaid.render(renderId, code)
            if (!cancelled) {
              node.innerHTML = svg
              const svgEl = node.querySelector('svg')
              if (svgEl) {
                // Mermaid estimates foreignObject dimensions from the character count; measure everything first, then write.
                const foMeasurements = Array.from(svgEl.querySelectorAll('foreignObject')).flatMap((fo) => {
                  // SAFETY: mermaid's foreignObject holds an HTML element as its first child.
                  const child = fo.firstElementChild as HTMLElement | null
                  return child ? [{ fo, w: child.scrollWidth, h: child.scrollHeight }] : []
                })
                for (const { fo, w, h } of foMeasurements) {
                  const foW = Number.parseFloat(fo.getAttribute('width') || '0')
                  const foH = Number.parseFloat(fo.getAttribute('height') || '0')
                  if (w > foW + 1) {
                    fo.setAttribute('width', String(w + 4))
                  }
                  if (h > foH + 1) {
                    fo.setAttribute('height', String(h + 4))
                  }
                }
                // Mermaid's scoped CSS has high specificity, so fill and stroke go on as attributes.
                fixDarkModeContrast(svgEl)
              }
              // Force square corners on all SVG rects (sequence diagram actors, notes, etc.)
              for (const rect of Array.from(node.querySelectorAll('rect'))) {
                rect.setAttribute('rx', '0')
                rect.setAttribute('ry', '0')
              }
              // Diagrams with bindFunctions carry event handlers that innerHTML cannot capture, so those render fresh every time.
              if (!bindFunctions) {
                if (renderedSvgCache.size >= RENDERED_SVG_CACHE_MAX) {
                  const oldest = renderedSvgCache.keys().next().value
                  if (oldest !== undefined) {
                    renderedSvgCache.delete(oldest)
                  }
                }
                renderedSvgCache.set(cacheKey, node.innerHTML)
              }
              bindFunctions?.(node)
              send({ kind: 'finished' })
            }
          } catch (err) {
            if (!cancelled) {
              send({
                kind: 'failed',
                message: err instanceof Error ? err.message : 'Failed to render diagram',
                key: cacheKey,
              })
            }
          }
        }

        void run()
        return () => {
          cancelled = true
          // mermaid.render() can leave orphaned temp elements in the DOM on re-render/unmount.
          node.innerHTML = ''
          document.getElementById(renderId)?.remove()
        }
      }),
      (stop) => Effect.sync(stop),
    ),
  )

// Renders into the element, again whenever the code or the theme changes (the React effect's deps).
export const RenderMermaid = Mount.makeStream(
  'RenderMermaid',
  { args: { code: Schema.String, dataTheme: Schema.String } },
  (node: HTMLElement, _args, changes) =>
    changes.pipe(Stream.switchMap(({ code, dataTheme }) => renderDiagram(node, code, dataTheme))),
)

export const MermaidDiagramBodyProps = Schema.Struct({
  code: Schema.String,
  className: Schema.optional(Schema.String),
  // Max width constraint, defaults to 100%.
  maxWidth: Schema.optional(Schema.String),
  // Show fullscreen button, defaults to true.
  showFullscreenButton: Schema.optional(Schema.Boolean),
})

export const MermaidDiagramBodyEvents = UiSchema.TaggedEnum({ RequestedFullscreen: {} })

const MermaidDiagramBodyMessage = UiSchema.TaggedEnum({
  StartedRender: {},
  FinishedRender: {},
  FailedRender: { message: Schema.String, key: Schema.String },
  ChangedDataTheme: { dataTheme: Schema.String },
  ChangedDiagramInput: {},
  ClickedFullscreen: {},
})

const toRenderMessage = (result: RenderResult) => {
  switch (result.kind) {
    case 'started':
      return MermaidDiagramBodyMessage.StartedRender()
    case 'finished':
      return MermaidDiagramBodyMessage.FinishedRender()
    case 'failed':
      return MermaidDiagramBodyMessage.FailedRender({ message: result.message, key: result.key })
  }
}

// Track data-theme attribute changes on <html> so the diagram renders again on a theme switch.
const dataThemeStream = Stream.callback<ReturnType<typeof MermaidDiagramBodyMessage.ChangedDataTheme>>((queue) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.attributeName === 'data-theme') {
            Queue.offerUnsafe(
              queue,
              MermaidDiagramBodyMessage.ChangedDataTheme({ dataTheme: document.documentElement.getAttribute('data-theme') ?? '' }),
            )
          }
        }
      })
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
      return observer
    }),
    (observer) => Effect.sync(() => observer.disconnect()),
  ),
)

// The diagram without its fullscreen dialog. The `overlay` slot is drawn last inside the root, where the dialog's top-layer content goes.
export const MermaidDiagramBody = Html.component({
  name: 'MermaidDiagramBody',
  props: MermaidDiagramBodyProps,
  model: Schema.Struct({
    error: Schema.NullOr(Schema.String),
    loading: Schema.Boolean,
    dataTheme: Schema.String,
    failedKey: Schema.NullOr(Schema.String),
  }),
  message: MermaidDiagramBodyMessage,
  events: MermaidDiagramBodyEvents,
  slots: ['overlay'],
}).make({
  init: () => ({ error: null, loading: true, dataTheme: currentDataTheme(), failedKey: null }),
  update: {
    StartedRender: ($) => $.evolve({ loading: true, error: null }),
    FinishedRender: ($) => $.evolve({ loading: false, error: null }),
    FailedRender: ($, { message, key }) => $.evolve({ error: message, loading: false, failedKey: key }),
    ChangedDataTheme: ($, { dataTheme }) => $.evolve({ dataTheme }),
    // While the error view is drawn there is no element to render into, so a new code or theme starts it over from here.
    ChangedDiagramInput: ($) =>
      $.model.error !== null && $.model.failedKey !== cacheKeyOf($.model.dataTheme, $.props.code)
        ? $.evolve({ error: null, loading: true, failedKey: null })
        : $.model,
    ClickedFullscreen: ($) => $.emit(MermaidDiagramBodyEvents.RequestedFullscreen()),
  },
  subscriptions: ({ model, props }) => [
    Subscription.make('theme', dataThemeStream),
    Subscription.make('input', [props.code, model.dataTheme], () =>
      Stream.make(MermaidDiagramBodyMessage.ChangedDiagramInput()),
    ),
  ],
  view: (h, model) => {
    const { code, className, maxWidth = '100%', showFullscreenButton = true } = h.props
    if (model.error !== null) {
      return h.div
        .class(cn('text-xs font-mono bg-muted/50 rounded p-2 overflow-auto', className))
        .style({ maxWidth })
        .children(
          h.pre.class('whitespace-pre-wrap text-muted-foreground').children(code),
          // Inline styles required: prose-terminal CSS reset sets margin:0 on all descendants
          h.div
            .class('text-[10px] text-muted-foreground/60 italic')
            .style({ marginTop: '8px', marginBottom: '8px', marginLeft: '12px' })
            .children('mermaid syntax error, showing source'),
        )
    }

    return h.div
      .class('relative')
      .style({ maxWidth })
      .children(
        h.div
          .class(cn('overflow-x-auto [&_svg]:max-w-full', model.loading && 'animate-pulse bg-muted rounded h-24', className))
          .onMount(RenderMermaid({ code, dataTheme: model.dataTheme }).pipe(Mount.map(toRenderMessage))),
        showFullscreenButton &&
          !model.loading &&
          h.div
            .class('absolute right-2 top-2')
            .attr('contenteditable', 'false')
            .children(
              // The click's and mousedown's `stopPropagation()` are not reproduced: the kit's handlers cannot stop it.
              Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6' })
                .on('click', MermaidDiagramBodyMessage.ClickedFullscreen())
                .children(Icon(h, 'Expand', Expand, { class: 'h-3.5 w-3.5 text-accent hover:text-accent/80 transition-colors' })),
            ),
        h.slots.overlay,
      )
  },
})

export const MermaidDiagramProps = MermaidDiagramBodyProps

const MermaidDiagramMessage = UiSchema.TaggedEnum({
  RequestedOpenFullscreen: {},
  RequestedCloseFullscreen: {},
})

// `MermaidDiagram(h, { props: { code, className, maxWidth, showFullscreenButton } })`: the diagram and, behind its expand button, the same diagram in a dialog.
// Radix's `onEscapeKeyDown` `stopPropagation()` is not reproduced: the kit's close request cannot stop the key.
export const MermaidDiagram = Html.component({
  name: 'MermaidDiagram',
  props: MermaidDiagramProps,
  model: Schema.Struct({ isFullscreenOpen: Schema.Boolean }),
  message: MermaidDiagramMessage,
}).make({
  init: () => ({ isFullscreenOpen: false }),
  update: {
    RequestedOpenFullscreen: ($) => $.evolve({ isFullscreenOpen: true }),
    RequestedCloseFullscreen: ($) => $.evolve({ isFullscreenOpen: false }),
  },
  view: (h, model) =>
    Dialog(h, {
      props: { open: model.isFullscreenOpen },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => MermaidDiagramMessage.RequestedCloseFullscreen(),
      },
      view: (dialog) =>
        MermaidDiagramBody(h, {
          key: 'inline',
          props: h.props,
          onEmit: { RequestedFullscreen: () => MermaidDiagramMessage.RequestedOpenFullscreen() },
          slots: {
            overlay:
              DialogContent(h, dialog, {
                class:
                  '!max-w-[95vw] !w-[95vw] !h-[95vh] !p-2 !gap-0 overflow-auto [&_svg]:!max-w-none [&_svg]:!w-full [&_svg]:!h-auto',
                children: [
                  MermaidDiagramBody(h, {
                    key: 'fullscreen',
                    props: {
                      code: h.props.code,
                      showFullscreenButton: false,
                      maxWidth: 'none',
                      className: 'w-full [&>div]:w-full',
                    },
                  }),
                ],
              }) ?? View.text(''),
          },
        }),
    }),
})

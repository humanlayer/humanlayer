import { Mount, Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Expand } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'
import { Button } from './button.ui'
import { Dialog, DialogContent } from './dialog.ui'
import { fixDarkModeContrast, getThemeVariables, RENDERED_SVG_CACHE_MAX, renderedSvgCache } from './mermaid-diagram'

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

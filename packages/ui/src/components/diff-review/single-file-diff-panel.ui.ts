import { Component, Mount } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { areOptionsEqual, DIFFS_TAG_NAME, FileDiff, getSingularPatch } from '@pierre/diffs'
import type { WorkerPoolManager } from '@pierre/diffs/worker'
import { Effect, Schema, Stream } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { themeToShiki } from '../../lib/shiki-theme-mapping'
import { diffLayoutUnsafeCSS, diffThemeStyleOverrides } from '../conversation-stream/diff-style-overrides'
import type { DiffStyle } from '../diff-style-provider.ui'
import type { Theme } from '../theme-provider.ui'
import { DiffLoadingSkeleton } from './diff-loading-skeleton.ui'

export interface SingleFileDiffPanelProps {
  fileName: string
  patch?: string
  binary?: boolean
  loading?: boolean
}

const themeStyle = Object.entries(diffThemeStyleOverrides)
  .map(([name, value]) => `${name}: ${String(value)}`)
  .join('; ')

// Pierre's `FileDiff` on the host node, as the React `PatchDiff` drove it: hydrate once, then `setOptions` and `render` on each change, forcing a re-render only when the options differ.
// The pool is the first args' and is only used by the instance built then, as the React instance took the context's pool once.
const DrawPatchDiff = Mount.makeStream(
  'UiDrawPatchDiff',
  {
    args: {
      patch: Schema.String,
      theme: Schema.String,
      diffStyle: Schema.Literals(['split', 'unified']),
      workerPool: opaque<WorkerPoolManager | undefined>(),
    },
  },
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
        yield* Stream.runForEach(changes, ({ patch, theme, diffStyle, workerPool }) =>
          Effect.sync(() => {
            if (!(node instanceof HTMLElement)) {
              return
            }
            const fileDiff = getSingularPatch(patch)
            const options = {
              theme,
              diffStyle,
              diffIndicators: 'classic',
              disableFileHeader: true,
              overflow: 'wrap',
              unsafeCSS: diffLayoutUnsafeCSS,
            } as const
            if (instance === undefined) {
              instance = new FileDiff(options, workerPool, true)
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

const DiffPlaceholder = <Msg>(h: Html.H<Msg>, input: { readonly title: string; readonly message: string }) =>
  h.div
    .attr('data-testid', 'single-file-diff-panel')
    .class('flex min-h-0 flex-1 items-center justify-center bg-background p-8')
    .children(
      h.div
        .class('max-w-md border border-dashed border-border px-6 py-5 text-center')
        .children(
          h.p.class('truncate text-sm font-medium').children(input.title),
          h.p.class('mt-1 text-xs text-muted-foreground').children(input.message),
        ),
    )

// `SingleFileDiffPanel(h, { fileName, patch, binary, loading, theme, diffStyle, workerPool? })`.
// `theme` and `diffStyle` are what `useTheme` and `useDiffStyle` returned: read them from the providers (`h.reads.theme.theme`, `diffStyleOf(h.reads.diffStyle)`) and pass them down.
// `workerPool` is the pool React took from `WorkerPoolContext`; without it the diff tokenizes on the main thread.
export const SingleFileDiffPanel = <Msg>(
  h: Html.H<Msg>,
  input: Pick<SingleFileDiffPanelProps, 'fileName' | 'patch' | 'binary' | 'loading'> & {
    readonly theme: Theme
    readonly diffStyle: DiffStyle
    readonly workerPool?: WorkerPoolManager | undefined
  },
) => {
  if (input.binary === true) {
    return DiffPlaceholder(h, { title: input.fileName, message: 'Binary file cannot be displayed.' })
  }
  if (input.loading === true || !input.patch) {
    return h.div
      .attr('data-testid', 'single-file-diff-panel')
      .class('min-h-0 flex-1 overflow-hidden')
      .children(DiffLoadingSkeleton(h, { diffStyle: input.diffStyle }))
  }
  return h.div
    .attr('data-testid', 'single-file-diff-panel')
    .class('min-h-0 flex-1 overflow-auto bg-background')
    .children(
      h
        .el(DIFFS_TAG_NAME)
        .attr('style', themeStyle)
        .onMount(
          DrawPatchDiff({
            patch: input.patch,
            theme: themeToShiki[input.theme] ?? 'github-dark',
            diffStyle: input.diffStyle,
            workerPool: input.workerPool,
          }),
        ),
    )
}

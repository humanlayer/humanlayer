import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { areOptionsEqual, DIFFS_TAG_NAME, FileDiff, parseDiffFromFile } from '@pierre/diffs'
import { Effect, Schema, Stream } from 'effect'

import { bridgeStream, readBridge } from '../../effect-ui/bridge'
import { ThemeBridge } from '../../effect-ui/theme-bridge'
import { themeToShiki } from '../../lib/shiki-theme-mapping'
import { DiffStyleProvider, diffStyleOf } from '../diff-style-provider.ui'
import type { Theme } from '../theme-provider.ui'
import { diffLayoutUnsafeCSS, diffThemeStyleOverrides } from './diff-style-overrides'

export const shikiThemeOf = (bridged: { readonly theme: Theme } | undefined): string =>
  (bridged === undefined ? undefined : themeToShiki[bridged.theme]) ?? 'github-dark'

export const themeStyle = Object.entries(diffThemeStyleOverrides)
  .map(([name, value]) => `${name}: ${String(value)}`)
  .join('; ')

// Pierre's `FileDiff` on the host node, as the React `MultiFileDiff` drove it: hydrate once, then `setOptions` and
// `render` on each change, forcing a re-render only when the options differ. It sends nothing.
const DrawDiff = Mount.makeStream(
  'UiDrawDiff',
  {
    args: {
      fileName: Schema.String,
      oldContents: Schema.String,
      newContents: Schema.String,
      theme: Schema.String,
      diffStyle: Schema.Literals(['split', 'unified']),
    },
  },
  (node: unknown, _args, changes) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* (_queue) {
        let instance: FileDiff | undefined
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            instance?.cleanUp()
            instance = undefined
          }),
        )
        yield* Stream.runForEach(changes, ({ fileName, oldContents, newContents, theme, diffStyle }) =>
          Effect.sync(() => {
            if (!(node instanceof HTMLElement)) {
              return
            }
            const fileDiff = parseDiffFromFile(
              { name: fileName, contents: oldContents },
              { name: fileName, contents: newContents },
            )
            const options = {
              theme,
              diffStyle,
              diffIndicators: 'classic',
              disableFileHeader: true,
              overflow: 'wrap',
              unsafeCSS: diffLayoutUnsafeCSS,
            } as const
            if (instance === undefined) {
              // No worker pool: the pool belongs to the app shell, so diffs tokenize on the main thread here.
              instance = new FileDiff(options, undefined, true)
              instance.hydrate({
                fileDiff,
                fileContainer: node,
                lineAnnotations: undefined,
                prerenderedHTML: undefined,
              })
            }
            const forceRender = !areOptionsEqual(instance.options, options)
            instance.setOptions(options)
            instance.render({ forceRender, fileDiff, lineAnnotations: undefined })
          }),
        ).pipe(Effect.forkScoped)
      }),
    ).pipe(Stream.map(() => Component.noop)),
)

const DiffViewerMessage = UiSchema.TaggedEnum({ ChangedShikiTheme: { shikiTheme: Schema.String } })

// With showFullFile and a fileSnapshot the edit is applied to the snapshot, giving full-file before/after contents; both
// sides then end in a newline so Pierre draws no "No newline at end of file" marker.
const contentsOf = (input: {
  readonly oldContent: string
  readonly newContent: string
  readonly showFullFile: boolean
  readonly fileSnapshot: string | undefined
}): { readonly oldFileContents: string; readonly newFileContents: string } => {
  let oldFileContents = input.oldContent ?? ''
  let newFileContents = input.newContent ?? ''

  if (input.showFullFile && input.fileSnapshot) {
    const idx = input.fileSnapshot.indexOf(input.oldContent)
    if (idx !== -1) {
      oldFileContents = input.fileSnapshot
      newFileContents =
        input.fileSnapshot.slice(0, idx) + input.newContent + input.fileSnapshot.slice(idx + input.oldContent.length)
    }
  }

  if (oldFileContents && !oldFileContents.endsWith('\n')) {
    oldFileContents += '\n'
  }
  if (newFileContents && !newFileContents.endsWith('\n')) {
    newFileContents += '\n'
  }
  return { oldFileContents, newFileContents }
}

// The port of `DiffViewer`. Draw it as `DiffViewer(h, { props: { oldContent, newContent, mode?, showFullFile?, fileSnapshot?, fileName? } })`.
// The theme comes from the bridged theme (what `useTheme` read) and the style from an optional `DiffStyleProvider` above ('unified' without one).
export const DiffViewer = Html.component({
  name: 'UiDiffViewer',
  props: Schema.Struct({
    oldContent: Schema.String,
    newContent: Schema.String,
    mode: Schema.optional(Schema.Literals(['split', 'unified'])),
    showFullFile: Schema.optional(Schema.Boolean),
    fileSnapshot: Schema.optional(Schema.String),
    fileName: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({ shikiTheme: Schema.String }),
  message: DiffViewerMessage,
  reads: { diffStyle: { owner: DiffStyleProvider, optional: true } },
}).make({
  init: ($) => $.set({ shikiTheme: shikiThemeOf(readBridge(ThemeBridge)) }),
  update: {
    ChangedShikiTheme: ($, { shikiTheme }) => $.evolve({ shikiTheme }),
  },
  subscriptions: () => [
    Subscription.make(
      'theme',
      bridgeStream(ThemeBridge).pipe(
        Stream.map((bridged) => DiffViewerMessage.ChangedShikiTheme({ shikiTheme: shikiThemeOf(bridged) })),
      ),
    ),
  ],
  view: (h, model) => {
    const resolvedMode = h.props.mode ?? diffStyleOf(h.reads.diffStyle)
    const { oldFileContents, newFileContents } = contentsOf({
      oldContent: h.props.oldContent,
      newContent: h.props.newContent,
      showFullFile: h.props.showFullFile ?? false,
      fileSnapshot: h.props.fileSnapshot,
    })
    return h
      .el(DIFFS_TAG_NAME)
      .attr('style', themeStyle)
      .onMount(
        DrawDiff({
          fileName: h.props.fileName ?? 'file',
          oldContents: oldFileContents,
          newContents: newFileContents,
          theme: model.shikiTheme,
          diffStyle: resolvedMode === 'split' ? 'split' : 'unified',
        }),
      )
  },
})

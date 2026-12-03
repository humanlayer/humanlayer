import { Command, Component, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Editor } from '@tiptap/react'
import { Effect, Schema } from 'effect'
import { Check, ChevronLeft, ChevronRight, Copy, Download, Expand, Search, X } from 'lucide'

import { Icon } from '../effect-ui/icon'
import {
  isHtmlFile,
  isImageFile,
  isJsonFile,
  isJsonlFile,
  isPdfFile,
  isPreviewableFile,
  isRenderedArtifactFile,
} from '../lib/file-types'
import { cn } from '../lib/utils'
import type {
  BlockClickInfo,
  CommentBlockHoverInfo,
  CommentClickInfo,
  ExternalBlockComment,
} from '../markdown-viewer/CommentGutter'
import type { GutterItemInfo } from '../markdown-viewer/CommentGutterOverlay.ui'
import type { CustomLanguageRenderersUi } from '../markdown-viewer/CodeBlock.ui'
import type { CommentData, SelectionInfo } from '../markdown-viewer/MarkdownViewer.ui'
import { MarkdownViewer } from '../markdown-viewer/MarkdownViewer.ui'
import { ArtifactRaw } from './artifact-raw.ui'
import type { CommentedLineAuthor } from './commented-line.ui'
import { Button } from './button.ui'
import { DropdownMenuItem, type DropdownMenuParts } from './dropdown-menu.ui'
import { JsonArtifactView } from './json-artifact/json-artifact-view.ui'
import { KeyboardShortcut } from './keyboard-shortcut.ui'
import { Tabs, TabsContent, TabsList, TabsRoot, TabsTrigger } from './tabs.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip.ui'

export type ArtifactViewMode = 'rendered' | 'raw' | 'diff'

// A srcdoc frame inherits the app origin, so allow-same-origin would hand
// artifact scripts the app's storage and cookies. Keep it out of this list.
export const HTML_SRCDOC_SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox'

export interface ArtifactViewerViewOption {
  value: ArtifactViewMode
  label: string
  disabled: boolean
}

export function getArtifactViewerViewOptions(fileName?: string, includeDiff = false): ArtifactViewerViewOption[] {
  const name = fileName ?? ''
  const previewable = isPreviewableFile(name)
  const options: ArtifactViewerViewOption[] = [
    {
      value: 'rendered',
      label: 'RENDERED',
      disabled: !isRenderedArtifactFile(name) || previewable,
    },
    { value: 'raw', label: 'RAW', disabled: previewable },
  ]
  if (includeDiff) options.push({ value: 'diff', label: 'DIFF', disabled: true })
  return options
}

export function getDisplayedArtifactViewMode(fileName: string | undefined, viewMode: ArtifactViewMode): ArtifactViewMode {
  return isPreviewableFile(fileName ?? '') ? 'rendered' : viewMode
}

/**
 * Returns true when in-app search is applicable to this artifact type.
 * Image, PDF, HTML, and unsupported S3 previews do not support in-app search
 * so the browser's native find can still work for those.
 */
export function isArtifactSearchEnabled(fileName?: string, storageType?: string): boolean {
  const fname = fileName ?? ''
  const isImage = isImageFile(fname)
  const isPdf = isPdfFile(fname)
  const isHtml = isHtmlFile(fname)
  const isPreviewable = isPreviewableFile(fname)
  const isS3 = storageType === 's3'
  return !(isImage || isPdf || isHtml || (isS3 && !isPreviewable))
}

const COPIED_RESET_DELAY = '2 seconds'

// @uidotdev/usehooks' useCopyToClipboard: the async clipboard API, then a hidden textarea and execCommand.
const oldSchoolCopy = (text: string) => {
  const textarea = document.createElement('textarea')
  textarea.value = text
  document.body.appendChild(textarea)
  textarea.select()
  document.execCommand('copy')
  document.body.removeChild(textarea)
}

const copyToClipboard = (text: string) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
    Effect.catch(() => Effect.sync(() => oldSchoolCopy(text))),
  )

/**
 * Copies `content` and sends nothing back. A consumer whose dropdown holds `ContentCopyMenuItem` runs it when the
 * menu reports `Picked({ value: CONTENT_COPY_MENU_VALUE })`: `$.run(CopyArtifactContents.make({ content }))`.
 */
export const CopyArtifactContents = Command.make(
  'ui/CopyArtifactContents',
  { args: { content: Schema.String } },
  ({ content }) => copyToClipboard(content).pipe(Effect.as(Component.noop)),
)

const ContentCopyActionMessage = UiSchema.TaggedEnum({
  ClickedCopyContents: {},
  ElapsedCopiedReset: {},
})

const CopyContentsAndWait = Command.make('ui/CopyContentsAndWait', { args: { content: Schema.String } }, ({ content }) =>
  copyToClipboard(content).pipe(
    Effect.andThen(Effect.sleep(COPIED_RESET_DELAY)),
    Effect.as(ContentCopyActionMessage.ElapsedCopiedReset()),
  ),
)

// The port of `useContentCopyAction(content)`: the `copied` flag for two seconds after a copy.
// Call: `ContentCopyAction(h, { key, props: { content }, view: (copyAction) => ... ContentCopyButton(h, { action: copyAction }) })`.
export const ContentCopyAction = Html.component({
  name: 'UiContentCopyAction',
  props: Schema.Struct({ content: Schema.String }),
  model: Schema.Struct({ copied: Schema.Boolean }),
  message: ContentCopyActionMessage,
}).make({
  init: () => ({ copied: false }),
  update: {
    // The icon swaps at once, as React set `copied` right after starting the copy.
    ClickedCopyContents: ($) => $.evolve({ copied: true }).run(CopyContentsAndWait.make({ content: $.props.content })),
    ElapsedCopiedReset: ($) => $.evolve({ copied: false }),
  },
  parts: (p, model) => ({
    copied: model.copied,
    button: p.part('button', (button) => button.on('click', ContentCopyActionMessage.ClickedCopyContents())),
  }),
})

export type ContentCopyActionParts = Component.Headless.Parts<typeof ContentCopyAction>

const contentCopyButton = <Msg>(
  h: Html.H<Msg>,
  key: string,
  action: ContentCopyActionParts,
  className: string | undefined,
) =>
  Tooltip(h, {
    key,
    props: {},
    view: (tooltip) =>
      TooltipTrigger(
        tooltip,
        action.button(
          Button(h, { variant: 'ghost', size: 'icon', class: cn('h-6 w-6', className) }).attrs({
            'aria-label': 'Copy contents',
          }),
        ),
      ).children(
        action.copied
          ? Icon(h, 'Check', Check, { class: 'h-3 w-3 text-success' })
          : Icon(h, 'Copy', Copy, { class: 'h-3 w-3' }),
        TooltipContent(h, tooltip, { children: [h.p.children('Copy contents')] }),
      ),
  })

/**
 * Copy-all-content button with icon-swap feedback.
 * `ContentCopyButton(h, { key, content, class? })` owns its copy state; `ContentCopyButton(h, { key, action, class? })`
 * draws the button of a `ContentCopyAction` the caller owns. The key names the tooltip (and the owned action).
 */
export const ContentCopyButton = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key: string
    readonly content?: string | undefined
    readonly action?: ContentCopyActionParts | undefined
    readonly class?: string | undefined
  },
) =>
  input.action !== undefined
    ? contentCopyButton(h, input.key, input.action, input.class)
    : ContentCopyAction(h, {
        key: input.key,
        props: { content: input.content ?? '' },
        view: (action) => contentCopyButton(h, `${input.key}-tooltip`, action, input.class),
      })

/** The value of the menu entry `ContentCopyMenuItem` draws: list it in the dropdown's `items`. */
export const CONTENT_COPY_MENU_VALUE = 'copy-artifact-contents'

// The menu reports `Picked({ value: CONTENT_COPY_MENU_VALUE })`; the consumer copies with `CopyArtifactContents`.
export const ContentCopyMenuItem = <Msg>(h: Html.H<Msg>, menu: DropdownMenuParts) =>
  DropdownMenuItem(h, menu, { value: CONTENT_COPY_MENU_VALUE, children: ['Copy artifact contents'] })

const DownloadArtifactContents = Command.make(
  'ui/DownloadArtifactContents',
  {
    args: {
      content: Schema.String,
      fileName: Schema.optional(Schema.String),
      imageUrl: Schema.optional(Schema.NullOr(Schema.String)),
    },
  },
  ({ content, fileName, imageUrl }) =>
    Effect.tryPromise(async () => {
      const downloadName = fileName ?? 'artifact'
      // The `download` attribute is ignored for cross-origin hrefs, so S3 artifacts are fetched and downloaded through a same-origin blob URL.
      let objectUrl: string
      if (imageUrl) {
        const response = await fetch(imageUrl)
        const blob = await response.blob()
        objectUrl = URL.createObjectURL(blob)
      } else {
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
        objectUrl = URL.createObjectURL(blob)
      }
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = downloadName
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(objectUrl)
    }).pipe(Effect.ignore, Effect.as(Component.noop)),
)

const ContentDownloadMessage = UiSchema.TaggedEnum({ ClickedDownload: {} })

// Download-artifact button. For S3-stored artifacts (`imageUrl` present) the file comes from the pre-signed URL; otherwise `content` is serialised to a Blob.
// Call: `ContentDownloadButton(h, { key, props: { content, fileName?, imageUrl? } })`.
export const ContentDownloadButton = Html.component({
  name: 'UiContentDownloadButton',
  props: Schema.Struct({
    content: Schema.String,
    fileName: Schema.optional(Schema.String),
    imageUrl: Schema.optional(Schema.NullOr(Schema.String)),
  }),
  model: Schema.Struct({}),
  message: ContentDownloadMessage,
}).make({
  init: () => ({}),
  update: {
    ClickedDownload: ($) =>
      $.run(
        DownloadArtifactContents.make({
          content: $.props.content,
          fileName: $.props.fileName,
          imageUrl: $.props.imageUrl,
        }),
      ),
  },
  view: (h) =>
    Tooltip(h, {
      key: 'download',
      props: {},
      view: (tooltip) =>
        TooltipTrigger(
          tooltip,
          Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6' })
            .on('click', ContentDownloadMessage.ClickedDownload())
            .attrs({ 'aria-label': 'Download file' }),
        ).children(
          Icon(h, 'Download', Download, { class: 'h-3 w-3' }),
          TooltipContent(h, tooltip, { children: [h.p.children('Download file')] }),
        ),
    }),
})

const viewTabsOf = (options: ReadonlyArray<ArtifactViewerViewOption>) =>
  options.map((option) => ({ value: option.value, disabled: option.disabled }))

// SAFETY: every tab value comes from `getArtifactViewerViewOptions` or the caller's `views`, which are ArtifactViewMode values.
const asViewMode = (value: string) => value as ArtifactViewMode

/**
 * Standalone RENDERED/RAW tabs for use in external headers.
 * `ArtifactViewerTabs(h, { key, value, onValueChange: (mode) => msg, fileName?, size?, variant?, views? })`.
 */
export const ArtifactViewerTabs = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly value: ArtifactViewMode
    readonly onValueChange: (value: ArtifactViewMode) => Msg
    readonly fileName?: string | undefined
    readonly size?: 'sm' | 'default' | undefined
    readonly variant?: 'boxed' | 'underline' | undefined
    readonly views?: ReadonlyArray<ArtifactViewerViewOption> | undefined
  },
) => {
  const size = input.size ?? 'sm'
  const variant = input.variant ?? 'boxed'
  const viewOptions = input.views ?? getArtifactViewerViewOptions(input.fileName)
  const isUnderline = variant === 'underline'
  // Boxed keeps the pill's fixed height; underline fills the host row so the accent bar sits flush on the row's bottom hairline.
  const listHeight = isUnderline ? 'h-full' : size === 'sm' ? 'h-7' : 'h-8'
  const triggerClassName = isUnderline
    ? 'relative z-10 cursor-pointer text-xs px-2'
    : size === 'sm'
      ? 'cursor-pointer text-xs px-2 h-5'
      : 'cursor-pointer text-xs px-3 h-6'

  return Tabs(h, {
    key: input.key ?? 'viewer-tabs',
    props: {
      value: getDisplayedArtifactViewMode(input.fileName, input.value),
      tabs: viewTabsOf(viewOptions),
      variant,
    },
    onEmit: { Selected: ({ value }) => input.onValueChange(asViewMode(value)) },
    view: (tabs) =>
      TabsRoot(h, tabs, { class: isUnderline ? 'ml-1 h-full' : undefined }).children(
        TabsList(h, tabs, { variant, class: cn(listHeight, isUnderline && 'relative') }).children(
          viewOptions.map((option) =>
            TabsTrigger(h, tabs, { value: option.value, class: triggerClassName }).children(option.label),
          ),
        ),
      ),
  })
}

export interface ArtifactViewerInput<Msg> {
  /** Names the tabs and the copy button; give each viewer drawn in one view its own. */
  readonly key?: string | undefined
  readonly content: string
  readonly fileName?: string | undefined
  readonly imageUrl?: string | null | undefined
  readonly htmlSrcDoc?: string | null | undefined
  readonly iframeRenderKey?: string | number | bigint | undefined
  readonly storageType?: string | undefined
  readonly class?: string | undefined
  readonly defaultView?: ArtifactViewMode | undefined
  readonly tabValue?: ArtifactViewMode | undefined
  readonly onTabValueChange?: ((value: ArtifactViewMode) => Msg) | undefined
  readonly showResizeHotkeys?: boolean | undefined
  readonly stickyHeader?: boolean | undefined
  /** The message of the left arrow; the arrow is drawn when this or `onCollapse` is given. */
  readonly onExpand?: Msg | undefined
  readonly onCollapse?: Msg | undefined
  readonly noBorder?: boolean | undefined
  /** The message of the X button, drawn when given. */
  readonly onClose?: Msg | undefined
  /** Drawn after the view tabs. */
  readonly actionsMenu?: View.Input<Msg> | undefined
  readonly showHotkeyHints?: boolean | undefined
  /** The message of the maximize button, drawn when given. */
  readonly onFullscreen?: Msg | undefined
  readonly isFullscreen?: boolean | undefined
  readonly hideHeader?: boolean | undefined
  readonly comments?: CommentData[] | undefined
  readonly blockComments?: ExternalBlockComment[] | undefined
  readonly onCommentClick?: ((info: CommentClickInfo) => Msg) | undefined
  readonly onBlockClick?: ((info: BlockClickInfo) => Msg) | undefined
  readonly onSelectionChange?: ((info: SelectionInfo | null) => Msg) | undefined
  readonly commentedLines?: ReadonlyMap<number, ReadonlyArray<CommentedLineAuthor>> | undefined
  readonly onLineClick?: ((lineNumber: number) => Msg) | undefined
  readonly onGutterItemHover?: ((info: GutterItemInfo | null) => Msg) | undefined
  readonly onGutterItemClick?: ((info: GutterItemInfo) => Msg) | undefined
  readonly onCommentBlockHover?: ((info: CommentBlockHoverInfo | null) => Msg) | undefined
  /** React's `editorRef`: told once the editor exists. */
  readonly onEditorCreated?: ((editor: Editor) => Msg) | undefined
  readonly hideCommentGutter?: boolean | undefined
  readonly compactCommentGutter?: boolean | undefined
  readonly customLanguageRenderers?: CustomLanguageRenderersUi | undefined
  /** The overlay in the top-right of the content area (an ArtifactSearchBar). */
  readonly children?: View.Input<Msg> | undefined
  readonly searchEnabled?: boolean | undefined
  readonly onSearchToggleRequest?: Msg | undefined
  readonly searchQuery?: string | undefined
  readonly searchCurrentMatch?:
    | { readonly line: number; readonly occurrence: number; readonly charIndex: number }
    | null
    | undefined
  readonly showDownloadButton?: boolean | undefined
  /** React's `structuredSearchRef` handle: the query and active match of the rendered JSON tree (see `createJsonArtifactSearchHandle`). */
  readonly structuredSearchQuery?: string | undefined
  readonly structuredSearchActiveIndex?: number | undefined
}

const isMac = () => typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac')

const hotkeyHint = <Msg>(h: Html.H<Msg>, shortcut: string, label: string) =>
  h.span
    .class('flex items-center gap-1 flex-shrink-0')
    .children(KeyboardShortcut(h, { class: '!text-[10px]' }).children(shortcut), h.span.class('text-[10px]').children(label))

const hasOverlay = <Msg>(children: View.Input<Msg> | undefined) =>
  children !== undefined && children !== null && children !== false && children !== ''

/**
 * The artifact viewer: header (view tabs, search, fullscreen, copy, download, hints, close) over the rendered or raw content,
 * or an image, PDF or HTML frame. Callbacks are messages: `onClose` is the message of the X button, `onTabValueChange` maps the picked tab.
 * Where React kept the tab itself (`tabValue` not given) the Tabs owner does.
 */
export const ArtifactViewer = <Msg>(h: Html.H<Msg>, input: ArtifactViewerInput<Msg>) => {
  const {
    content,
    fileName,
    imageUrl,
    htmlSrcDoc,
    iframeRenderKey,
    storageType,
    defaultView = 'rendered',
    tabValue,
    showResizeHotkeys = false,
    stickyHeader = false,
    noBorder = false,
    showHotkeyHints = true,
    isFullscreen = false,
    hideHeader = false,
    hideCommentGutter = false,
    compactCommentGutter = false,
    searchEnabled = true,
    showDownloadButton = false,
    onSearchToggleRequest,
    onFullscreen,
    onClose,
  } = input
  const key = input.key ?? 'artifact-viewer'
  const jsonFile = isJsonFile(fileName ?? '')
  const jsonlFile = isJsonlFile(fileName ?? '')
  const structuredFile = jsonFile || jsonlFile
  const supportsRenderedView = isRenderedArtifactFile(fileName ?? '')
  const viewOptions = getArtifactViewerViewOptions(fileName)
  const isImage = isImageFile(fileName ?? '')
  const isPdf = isPdfFile(fileName ?? '')
  const isHtml = isHtmlFile(fileName ?? '')
  const isPreviewable = isPreviewableFile(fileName ?? '')
  const isS3Artifact = storageType === 's3'
  const isControlled = tabValue !== undefined
  const showResizeArrows = input.onExpand !== undefined || input.onCollapse !== undefined

  const frame = (src: { readonly srcdoc: string } | { readonly src: string }, title: string, sandbox: string | undefined) => {
    const iframe = h.iframe
      .attrs({ ...src, title, sandbox })
      .class('w-full h-[80vh] border-0')
    return iframeRenderKey === undefined ? iframe : iframe.key(String(iframeRenderKey))
  }

  const body = (tabs: Parameters<typeof TabsContent<Msg>>[1]) => {
    if (isImage && imageUrl) {
      return h.div
        .class('flex items-center justify-center p-4 min-h-[200px]')
        .children(h.img.attrs({ src: imageUrl, alt: fileName ?? 'Image' }).class('max-w-full max-h-[80vh] object-contain'))
    }
    if (isPdf && imageUrl) {
      return frame({ src: imageUrl }, fileName ?? 'PDF', undefined)
    }
    if (isHtml && htmlSrcDoc) {
      return frame({ srcdoc: htmlSrcDoc }, fileName ?? 'HTML', HTML_SRCDOC_SANDBOX)
    }
    if (isHtml && imageUrl) {
      return frame(
        { src: imageUrl },
        fileName ?? 'HTML',
        'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox',
      )
    }
    if (isS3Artifact && !isPreviewable) {
      return h.div
        .class('flex items-center justify-center p-8 text-muted-foreground')
        .children(h.p.children('Preview not available for this file type'))
    }
    return h.div
      .class(cn('relative', structuredFile && 'h-full min-h-0'))
      .children(
        searchEnabled && hasOverlay(input.children)
          ? h.div
              .class(cn('sticky z-10 h-0 pointer-events-none', hideHeader ? 'top-0' : 'top-12'))
              .children(h.div.class('absolute right-3 top-2 pointer-events-auto').children(input.children))
          : null,
        TabsContent(h, tabs, { value: 'rendered', class: structuredFile ? 'm-0 h-full min-h-0' : 'm-0 p-4' })?.children(
          structuredFile
            ? JsonArtifactView(h, {
                content,
                kind: jsonlFile ? 'jsonl' : 'json',
                query: input.structuredSearchQuery,
                activeIndex: input.structuredSearchActiveIndex,
              })
            : MarkdownViewer(h, {
                key: content,
                props: {
                  content,
                  comments: input.comments,
                  blockComments: input.blockComments,
                  hideCommentGutter,
                  compactCommentGutter,
                  customLanguageRenderers: input.customLanguageRenderers,
                },
                onEmit: {
                  CreatedEditor: ({ editor }) => input.onEditorCreated?.(editor),
                  ChangedSelection: ({ info }) => input.onSelectionChange?.(info),
                  ClickedComment: ({ info }) => input.onCommentClick?.(info),
                  ClickedBlock: ({ info }) => input.onBlockClick?.(info),
                  ChangedCommentBlockHover: ({ info }) => input.onCommentBlockHover?.(info),
                  ChangedGutterItemHover: ({ info }) => input.onGutterItemHover?.(info),
                  ClickedGutterItem: ({ info }) => input.onGutterItemClick?.(info),
                },
              }),
        ),
        TabsContent(h, tabs, { value: 'raw', class: 'm-0' })?.children(
          ArtifactRaw(h, {
            content,
            commentedLines: input.commentedLines,
            onLineClick: input.onLineClick,
            searchQuery: input.searchQuery,
            searchCurrentMatch: input.searchCurrentMatch,
          }),
        ),
      )
  }

  const header = (tabs: Parameters<typeof TabsContent<Msg>>[1]) => {
    const expand = Button(h, { size: 'sm', variant: 'ghost', class: 'h-7 px-1.5' })
    const collapse = Button(h, { size: 'sm', variant: 'ghost', class: 'h-7 px-1.5' })
    return h.div
      .class(
        cn('flex h-12 items-center gap-2 border-b border-border px-2 bg-background', stickyHeader && 'sticky top-0 z-20'),
      )
      .children(
        showResizeArrows
          ? h.div.class('flex items-center gap-0.5 flex-shrink-0').children(
              Tooltip(h, {
                key: `${key}-expand`,
                props: {},
                view: (tooltip) =>
                  TooltipTrigger(
                    tooltip,
                    input.onExpand === undefined ? expand.disabled(true) : expand.on('click', input.onExpand),
                  ).children(
                    Icon(h, 'ChevronLeft', ChevronLeft, { class: 'h-4 w-4' }),
                    TooltipContent(h, tooltip, { children: ['Expand'] }),
                  ),
              }),
              Tooltip(h, {
                key: `${key}-collapse`,
                props: {},
                view: (tooltip) =>
                  TooltipTrigger(
                    tooltip,
                    input.onCollapse === undefined ? collapse.disabled(true) : collapse.on('click', input.onCollapse),
                  ).children(
                    Icon(h, 'ChevronRight', ChevronRight, { class: 'h-4 w-4' }),
                    TooltipContent(h, tooltip, { children: ['Collapse'] }),
                  ),
              }),
            )
          : null,
        TabsList(h, tabs, {
          variant: 'underline',
          class:
            'relative ml-1 h-full flex-shrink-0 after:absolute after:inset-x-0 after:bottom-0 after:z-0 after:h-0.5 after:bg-border/60',
        }).children(
          viewOptions.map((option) =>
            TabsTrigger(h, tabs, { value: option.value, class: 'relative z-10 cursor-pointer' }).children(option.label),
          ),
        ),
        input.actionsMenu,
        searchEnabled && onSearchToggleRequest !== undefined
          ? Tooltip(h, {
              key: `${key}-search`,
              props: {},
              view: (tooltip) =>
                TooltipTrigger(
                  tooltip,
                  Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6' })
                    .on('click', onSearchToggleRequest)
                    .attrs({ 'aria-label': 'Search in artifact' }),
                ).children(
                  Icon(h, 'Search', Search, { class: 'h-3 w-3' }),
                  TooltipContent(h, tooltip, {
                    children: [
                      h.p
                        .class('flex items-center gap-1')
                        .children('Search', ' ', KeyboardShortcut(h).children(isMac() ? 'Cmd+f' : 'Ctrl+f')),
                    ],
                  }),
                ),
            })
          : null,
        onFullscreen !== undefined
          ? Tooltip(h, {
              key: `${key}-fullscreen`,
              props: {},
              view: (tooltip) =>
                TooltipTrigger(
                  tooltip,
                  Button(h, { variant: 'ghost', size: 'icon', class: 'h-6 w-6' })
                    .on('click', onFullscreen)
                    .attrs({ 'aria-label': 'Fullscreen' }),
                ).children(
                  Icon(h, 'Expand', Expand, { class: 'h-3 w-3' }),
                  TooltipContent(h, tooltip, {
                    children: [
                      h.p.class('flex items-center gap-1').children('Fullscreen', ' ', KeyboardShortcut(h).children('f')),
                    ],
                  }),
                ),
            })
          : null,
        isS3Artifact ? null : ContentCopyButton(h, { key: `${key}-copy`, content }),
        showDownloadButton
          ? ContentDownloadButton(h, { key: `${key}-download`, props: { content, fileName, imageUrl } })
          : null,
        h.div
          .class('flex items-center gap-3 text-muted-foreground ml-auto overflow-hidden flex-shrink min-w-0')
          .children(
            showHotkeyHints
              ? [
                  showResizeHotkeys ? hotkeyHint(h, '⇧h/l', 'resize') : null,
                  hotkeyHint(h, 'h/l', 'view'),
                  hotkeyHint(h, 'j/k', 'scroll'),
                  hotkeyHint(h, 'gg/G', 'top/btm'),
                  hotkeyHint(h, 'esc', 'back'),
                  onFullscreen !== undefined ? hotkeyHint(h, 'f', 'fullscreen') : null,
                ]
              : null,
            onClose !== undefined
              ? Tooltip(h, {
                  key: `${key}-close`,
                  props: {},
                  view: (tooltip) =>
                    TooltipTrigger(
                      tooltip,
                      Button(h, { size: 'sm', variant: 'ghost', class: 'h-7 px-1.5 ml-1' })
                        .on('click', onClose)
                        .attrs({ 'aria-label': 'Close' }),
                    ).children(
                      Icon(h, 'X', X, { class: 'h-4 w-4' }),
                      TooltipContent(h, tooltip, {
                        children: [
                          h.p
                            .class('flex items-center gap-1')
                            .children(
                              isFullscreen ? 'Exit fullscreen' : 'Close',
                              ' ',
                              KeyboardShortcut(h).children(isFullscreen ? 'f' : 'esc'),
                            ),
                        ],
                      }),
                    ),
                })
              : null,
          ),
      )
  }

  const tabsElement = Tabs(h, {
    key,
    props: {
      value: isControlled ? getDisplayedArtifactViewMode(fileName, tabValue) : undefined,
      defaultValue: isControlled
        ? undefined
        : getDisplayedArtifactViewMode(fileName, supportsRenderedView ? defaultView : 'raw'),
      tabs: viewTabsOf(viewOptions),
      variant: 'underline',
    },
    onEmit: { Selected: ({ value }) => (isControlled ? input.onTabValueChange?.(asViewMode(value)) : undefined) },
    view: (tabs) =>
      TabsRoot(h, tabs, { class: cn('gap-0', structuredFile && 'h-full min-h-0') }).children(
        hideHeader ? null : header(tabs),
        body(tabs),
      ),
  })

  return h.div
    .class(cn(structuredFile && 'h-full min-h-0', !noBorder && 'border border-border', input.class))
    .children(tabsElement)
}

import { Component, Mount } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import { Editor, type NodeViewRendererProps } from '@tiptap/core'
import { Code } from '@tiptap/extension-code'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import { Highlight } from '@tiptap/extension-highlight'
import { Image } from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { BlockMath } from '@tiptap/extension-mathematics'
import { Mention } from '@tiptap/extension-mention'
import { TableKit } from '@tiptap/extension-table'
import { Typography } from '@tiptap/extension-typography'
import { Markdown } from '@tiptap/markdown'
import { NodeSelection } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { Effect, Exit, Fiber, Queue, Schema, Scope, Stream } from 'effect'
import { all, createLowlight } from 'lowlight'

import { opaque } from '../../effect-ui/opaque'
import { ArtifactSearch } from '../../markdown-viewer/ArtifactSearchExtension'
import { CodeBlock, type CustomLanguageRenderersUi } from '../../markdown-viewer/CodeBlock.ui'
import { FrontmatterBlock, FrontmatterNode } from '../../markdown-viewer/FrontmatterNode.ui'
import { parseFrontmatter } from '../../markdown-viewer/parseFrontmatter'
import { TaskItemComponent } from '../../markdown-viewer/TaskItemComponent.ui'
import { SectionFoldingExtension } from '../folding/SectionFoldingExtension'
import { CommentHighlightExtension } from './CommentHighlightExtension'
import { KeyboardFocusExtension } from './KeyboardFocusExtension'
import { extractRenderedSelection } from './rendered-range'
import { buildSelectionIntent, type SelectionResult } from './selection'

export const lowlight = createLowlight(all)

export type SelectionInputSource = 'mouse' | 'keyboard'
export type SelectionResultHandler = (result: SelectionResult, editor: Editor, source: SelectionInputSource) => void

export function selectionRectFallback(editor: Editor, from: number, to: number): DOMRect | null {
  try {
    const fromCoords = editor.view.coordsAtPos(from)
    const toCoords = editor.view.coordsAtPos(to)
    const left = Math.min(fromCoords.left, toCoords.left)
    const top = Math.min(fromCoords.top, toCoords.top)
    return new DOMRect(left, top, Math.abs(toCoords.right - left), Math.max(fromCoords.bottom, toCoords.bottom) - top)
  } catch {
    return null
  }
}

/**
 * Replace a live viewer editor's document with new artifact markdown, keeping
 * the editor instance. Mirrors creation: FrontmatterNode only inserts its block
 * in `onCreate`, so the swap re-inserts it in the same transaction. The
 * transaction emits `update`, which consumers use to re-derive the document.
 */
export function replaceEditorMarkdown(editor: Editor, content: string): void {
  const { data, body } = parseFrontmatter(content)
  const chain = editor.chain().setContent(body, { contentType: 'markdown' })
  if (Object.keys(data).length > 0) {
    chain.insertContentAt(0, { type: 'frontmatter', attrs: { data } }, { updateSelection: false })
  }
  chain.run()
}

export interface MarkdownViewerV2EditorOptions {
  readonly content: string
  /** The port of `customLanguageRenderers`: renderers are view functions, not React components. */
  readonly customLanguageRenderers?: CustomLanguageRenderersUi | undefined
}

type ProseMirrorNode = NodeViewRendererProps['node']
type NodeDecorations = NodeViewRendererProps['decorations']

// What tiptap's `NodeViewContent` does with the content element its node view made: put it inside the element that carries `data-node-view-content`. Put on the node view's root element, which holds that element.
const HostNodeViewContent = Mount.make(
  'HostNodeViewContent',
  { args: { content: opaque<HTMLElement | null>() } },
  (node: HTMLElement, { content }) =>
    Effect.sync(() => {
      const target = node.querySelector('[data-node-view-content]')
      if (content !== null && target !== null && content.parentNode !== target) {
        target.appendChild(content)
      }
    }).pipe(Effect.as(Component.noop)),
)

const TaskItemNodeViewProps = Schema.Struct({ checked: Schema.Boolean, content: opaque<HTMLElement | null>() })

const TaskItemNodeView = Html.component({
  name: 'TaskItemNodeView',
  props: TaskItemNodeViewProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    TaskItemComponent(h, { checked: h.props.checked }).onMount(HostNodeViewContent({ content: h.props.content })),
})

const CodeBlockNodeViewProps = Schema.Struct({
  language: Schema.String,
  text: Schema.String,
  decorations: opaque<ReadonlyArray<unknown>>(),
  customRenderers: opaque<CustomLanguageRenderersUi | undefined>(),
  content: opaque<HTMLElement | null>(),
})

const CodeBlockNodeView = Html.component({
  name: 'CodeBlockNodeView',
  props: CodeBlockNodeViewProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    CodeBlock(h, {
      language: h.props.language,
      text: h.props.text,
      decorations: h.props.decorations,
      customRenderers: h.props.customRenderers,
    }).onMount(HostNodeViewContent({ content: h.props.content })),
})

const FrontmatterNodeViewProps = Schema.Struct({ data: opaque<Record<string, unknown>>() })

const FrontmatterNodeView = Html.component({
  name: 'FrontmatterNodeView',
  props: FrontmatterNodeViewProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => FrontmatterBlock(h, { props: { data: h.props.data } }),
})

interface HostedRoot<Props> {
  readonly setProps: (props: Props) => void
}

let nodeViewCount = 0

// What `ReactNodeViewRenderer(Component)` built: tiptap's `div.react-renderer.node-<name>` holds the component, which is mounted into it as its own root, and a content element ProseMirror fills when the node has content.
const hostedNodeView =
  <Props>(options: {
    readonly mount: (dom: HTMLElement, props: Props, key: string) => Effect.Effect<HostedRoot<Props>, never, Scope.Scope>
    readonly propsOf: (node: ProseMirrorNode, decorations: NodeDecorations, content: HTMLElement | null) => Props
  }) =>
  ({ editor, node, decorations }: NodeViewRendererProps) => {
    const dom = document.createElement(node.isInline ? 'span' : 'div')
    dom.classList.add('react-renderer', `node-${node.type.name}`)

    let content: HTMLElement | null = null
    if (!node.isLeaf) {
      content = document.createElement(node.isInline ? 'span' : 'div')
      content.dataset.nodeViewContentReact = ''
      content.dataset.nodeViewWrapper = ''
      // Chrome and Safari do not inherit white-space here without it (tiptap#1197).
      content.style.whiteSpace = 'inherit'
    }

    nodeViewCount += 1
    const scope = Scope.makeUnsafe()
    let current = node
    let root: HostedRoot<Props> | undefined
    let latest = options.propsOf(node, decorations, content)
    const mounting = Effect.runFork(
      options.mount(dom, latest, `node-view-${editor.instanceId}-${nodeViewCount}`).pipe(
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
      dom,
      contentDOM: content,
      update: (updated: ProseMirrorNode, updatedDecorations: NodeDecorations) => {
        if (updated.type !== current.type) {
          return false
        }
        current = updated
        latest = options.propsOf(updated, updatedDecorations, content)
        root?.setProps(latest)
        return true
      },
      selectNode: () => dom.classList.add('ProseMirror-selectednode'),
      deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
      // Events on the component's own markup (the copy button, the fold toggle) are the component's, not ProseMirror's.
      stopEvent: (event: Event) => {
        const target = event.target
        if (!(target instanceof Element) || !dom.contains(target) || content?.contains(target) === true) {
          return false
        }
        const isDragEvent = event.type.startsWith('drag')
        const isInput = ['INPUT', 'BUTTON', 'SELECT', 'TEXTAREA'].includes(target.tagName)
        if (isInput && event.type !== 'drop' && !isDragEvent) {
          return true
        }
        const handledByProseMirror =
          isDragEvent ||
          event.type === 'drop' ||
          event.type === 'copy' ||
          event.type === 'paste' ||
          event.type === 'cut' ||
          (event.type === 'mousedown' && NodeSelection.isSelectable(current))
        return !handledByProseMirror
      },
      // The component redraws its own markup: ProseMirror only watches the content element.
      ignoreMutation: (mutation: { readonly type: string; readonly target: Node }) => {
        if (content === null || current.isLeaf || current.isAtom) {
          return true
        }
        if (mutation.type === 'selection') {
          return false
        }
        if (content === mutation.target && mutation.type === 'attributes') {
          return true
        }
        return !content.contains(mutation.target)
      },
      destroy: () => {
        root = undefined
        Effect.runFork(Fiber.interrupt(mounting).pipe(Effect.andThen(Scope.close(scope, Exit.void))))
      },
    }
  }

const dataOf = (node: ProseMirrorNode): Record<string, unknown> => {
  const data: unknown = node.attrs.data
  return typeof data === 'object' && data !== null ? Object.fromEntries(Object.entries(data)) : {}
}

const taskItemNodeView = hostedNodeView<typeof TaskItemNodeViewProps.Type>({
  mount: (dom, props, key) => BrowserHost.mountEffect(TaskItemNodeView, props, dom, { head: false, key }),
  propsOf: (node, _decorations, content) => ({ checked: node.attrs.checked === true, content }),
})

const frontmatterNodeView = hostedNodeView<typeof FrontmatterNodeViewProps.Type>({
  mount: (dom, props, key) => BrowserHost.mountEffect(FrontmatterNodeView, props, dom, { head: false, key }),
  propsOf: (node) => ({ data: dataOf(node) }),
})

const codeBlockNodeViewOf = (customRenderers: CustomLanguageRenderersUi | undefined) =>
  hostedNodeView<typeof CodeBlockNodeViewProps.Type>({
    mount: (dom, props, key) => BrowserHost.mountEffect(CodeBlockNodeView, props, dom, { head: false, key }),
    propsOf: (node, decorations, content) => ({
      language: String(node.attrs.language ?? ''),
      text: node.textContent,
      decorations,
      customRenderers,
      content,
    }),
  })

/**
 * Create the read-only Artifact Viewer V2 TipTap editor: what `useMarkdownViewerV2Editor` returned, with the node views drawn by `@effect/ui`.
 * `content` seeds the editor and its frontmatter once; later content goes through `replaceEditorMarkdown`.
 * The caller owns the editor and calls `destroy()`; `markdownViewerV2EditorStream` does both.
 */
export const createMarkdownViewerV2Editor = (
  { content, customLanguageRenderers }: MarkdownViewerV2EditorOptions,
  onSelectionResult?: SelectionResultHandler,
): Editor => {
  const codeBlockNodeView = codeBlockNodeViewOf(customLanguageRenderers)
  const { data: frontmatterData, body } = parseFrontmatter(content)
  let mouseSelecting = false

  return new Editor({
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      Code,
      Markdown,
      Typography,
      Image,
      Highlight,
      Details,
      DetailsContent,
      DetailsSummary,
      TaskItem.extend({
        addNodeView() {
          return taskItemNodeView
        },
      }),
      TaskList,
      Mention,
      BlockMath,
      TableKit,
      CodeBlockLowlight.extend({
        addNodeView() {
          return codeBlockNodeView
        },
      }).configure({ lowlight }),
      FrontmatterNode.extend({
        addNodeView() {
          return frontmatterNodeView
        },
      }).configure({ data: frontmatterData }),
      KeyboardFocusExtension,
      SectionFoldingExtension,
      ArtifactSearch,
      CommentHighlightExtension,
    ],
    content: body,
    contentType: 'markdown',
    editable: false,
    editorProps: {
      attributes: { class: 'tiptap' },
      handleDOMEvents: {
        mousedown: (view) => {
          mouseSelecting = true
          view.dom.ownerDocument.addEventListener(
            'mouseup',
            () => {
              queueMicrotask(() => {
                mouseSelecting = false
              })
            },
            { once: true },
          )
          return false
        },
      },
    },
    onSelectionUpdate: ({ editor }) => {
      const handler = onSelectionResult
      if (!handler) {
        return
      }
      const source: SelectionInputSource = mouseSelecting ? 'mouse' : 'keyboard'
      const { from, to, empty } = editor.state.selection
      if (empty) {
        handler({ status: 'empty' }, editor, source)
        return
      }
      const rendered = extractRenderedSelection(editor.view.dom.ownerDocument.getSelection(), editor.view.dom as HTMLElement)
      if (!rendered) {
        handler({ status: 'empty' }, editor, source)
        return
      }
      const result = buildSelectionIntent(editor.state.doc, from, to, rendered.quote, rendered.rect)
      if (result.status === 'selection' && result.intent.rect == null) {
        handler(
          {
            status: 'selection',
            intent: { ...result.intent, rect: selectionRectFallback(editor, result.intent.from, result.intent.to) },
          },
          editor,
          source,
        )
        return
      }
      handler(result, editor, source)
    },
  })
}

/**
 * `useMarkdownViewerV2Editor` as a Stream for a Subscription: it emits the editor once, and destroys it when the Subscription stops.
 * Declare it with no deps: `Subscription.make('editor', markdownViewerV2EditorStream({ content }, onSelection).pipe(Stream.map((editor) => Message.CreatedEditor({ editor }))))`,
 * hold the editor in the Model (`opaque<Editor | null>()`, initially `null`) and pass it to `MarkdownViewerV2(h, { editor })`.
 * `onSelectionResult` is what React passed as the hook's second argument; it must be stable, as it is read at creation.
 * A stream cannot emit from its finalizer: reset the Model's `editor` yourself in the update that stops declaring the Subscription.
 */
export const markdownViewerV2EditorStream = (
  options: MarkdownViewerV2EditorOptions,
  onSelectionResult?: SelectionResultHandler,
): Stream.Stream<Editor> =>
  Stream.callback<Editor>(
    Effect.fnUntraced(function* (queue) {
      const editor = yield* Effect.acquireRelease(
        Effect.sync(() => createMarkdownViewerV2Editor(options, onSelectionResult)),
        (created) => Effect.sync(() => created.destroy()),
      )
      Queue.offerUnsafe(queue, editor)
    }),
  )

import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Editor as CoreEditor } from '@tiptap/core'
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
import type { Node } from '@tiptap/pm/model'
import type { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Effect, Queue, Schema, Stream } from 'effect'
import { all, createLowlight } from 'lowlight'

import { opaque } from '../effect-ui/opaque'
import { ArtifactSearch } from './ArtifactSearchExtension'
import { CodeBlock, type CustomLanguageRenderersUi } from './CodeBlock.ui'
import { CommentGutter, findLineNumberForText, getMarkdownLineAt, setExternalBlockComments } from './CommentGutter'
import type {
  BlockClickInfo,
  CommentBlockHoverInfo,
  CommentClickInfo,
  ExternalBlockComment,
} from './CommentGutter'
import { CommentGutterOverlay, type GutterItemInfo } from './CommentGutterOverlay.ui'
import { CommentMark } from './CommentMark'
import { type MatchableBlock, matchCommentToBlock } from './comment-matching'
import { effectNodeViewRenderer } from './effect-node-view'
import { FrontmatterBlock, FrontmatterNode } from './FrontmatterNode.ui'
import { parseFrontmatter } from './parseFrontmatter'
import { TaskItemComponent } from './TaskItemComponent.ui'

import '../styles/tiptap.css'

const lowlight = createLowlight(all)

export interface CommentData {
  commentId: string
  authorName: string
  authorAvatarUrl: string
  color?: string
  /** Text content of the block being commented on (rendered, no markdown syntax) */
  commentedUponBlockText: string
  /** Text content of the previous block (null if first block) */
  previousBlockText: string | null
  /** Text content of the next block (null if last block) */
  nextBlockText: string | null
  /** All unique participants in this comment's thread (root + reply authors) */
  participants?: Array<{ name: string; avatarUrl: string }>
}

export interface SelectionInfo {
  /** Absolute from position in the ProseMirror doc */
  from: number
  /** Absolute to position in the ProseMirror doc */
  to: number
  /** The selected text content */
  text: string
  /** 1-based line number of the selection start in the source markdown (best effort) */
  lineNumber: number | null
  /** Bounding rect of the selection for positioning UI elements (viewport coordinates) */
  rect: DOMRect
  /** Raw markdown source line at lineNumber (when available) - useful as fallback span */
  markdownLine?: string
}

/**
 * Apply comment marks to the editor doc using context-based block matching.
 * Matches blocks by textContent + previous/next block text for anchoring.
 * Code blocks don't allow marks, so we return them as external block comments instead.
 */
export function applyComments(editor: Editor, comments: CommentData[]): ExternalBlockComment[] {
  const { doc, tr } = editor.state
  let modified = false
  const externalBlockComments: ExternalBlockComment[] = []

  // First, remove all existing comment marks so deleted comments disappear
  const commentMarkType = editor.schema.marks.comment
  if (commentMarkType) {
    doc.descendants((node, pos) => {
      if (!node.isText) return
      const commentMark = node.marks.find((m) => m.type === commentMarkType)
      if (commentMark) {
        tr.removeMark(pos, pos + node.nodeSize, commentMarkType)
        modified = true
      }
    })
  }

  // Collect all textblocks with their prev/next context. Keep the matched
  // ProseMirror node alongside the MatchableBlock shape so we can inspect its
  // children (to detect block-level nodes that can't take an inline mark).
  const blocks: MatchableBlock[] = []
  const nodesByIdx: Node[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    blocks.push({ pos, text: node.textContent, nodeType: node.type.name, nodeSize: node.nodeSize })
    nodesByIdx.push(node)
  })

  for (const comment of comments) {
    // Find matching block using the shared context-based anchoring helper.
    const bestIdx = matchCommentToBlock(blocks, comment)
    if (bestIdx === -1) continue

    const best = blocks[bestIdx]!
    const bestNode = nodesByIdx[bestIdx]!

    // Un-markable: code blocks (existing) OR a textblock that markdown nested a
    // block-level node into (e.g. an inline image -> isInline === false). An inline
    // comment mark is schema-invalid across these for ANY range, so route to the
    // gutter exactly like code blocks instead of calling addMark.
    //
    // Predicate is `!child.isInline`, NOT `!child.isText`: mentions and inline math
    // are isInline=true and mark fine, so only true block-level children are routed.
    let hasNonInlineChild = false
    bestNode.forEach((child) => {
      if (!child.isInline) hasNonInlineChild = true
    })

    if (best.nodeType === 'codeBlock' || hasNonInlineChild) {
      externalBlockComments.push({
        commentId: comment.commentId,
        authorName: comment.authorName,
        authorAvatarUrl: comment.authorAvatarUrl,
        color: comment.color,
        blockPos: best.pos,
        participants: comment.participants || [],
      })
      continue
    }

    const markType = editor.schema.marks.comment
    if (markType === undefined) continue
    const mark = markType.create({
      commentId: comment.commentId,
      authorName: comment.authorName,
      authorAvatarUrl: comment.authorAvatarUrl,
      color: comment.color || '#fbbf24',
      lineNumber: 0,
      participants: comment.participants || [],
    })

    // Mark the entire block. nodeSize gives the boundary-correct content span
    // (content start pos+1, content end pos+nodeSize-1), which fixes prior
    // under-marking of blocks containing inline atoms (mentions / inline math).
    const from = best.pos + 1
    const to = best.pos + best.nodeSize - 1
    try {
      tr.addMark(from, to, mark)
      modified = true
    } catch (err) {
      // Backstop only — tr.addMark is atomic (throws before committing any steps,
      // verified), so the shared tr stays clean and other comments still apply.
      // Proactive gutter routing above handles the known crash shape; this catches
      // any other unexpected invalid range. Log + skip this one comment.
      console.warn('skipped un-markable comment', { commentId: comment.commentId, err })
    }
  }

  if (modified) {
    editor.view.dispatch(tr)
  }

  return externalBlockComments
}

const CodeBlockNodeView = Html.component({
  name: 'MarkdownCodeBlockNodeView',
  props: Schema.Struct({
    language: Schema.String,
    text: Schema.String,
    decorations: opaque<ReadonlyArray<unknown>>(),
    customRenderers: opaque<CustomLanguageRenderersUi | undefined>(),
  }),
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
    }),
})

const TaskItemNodeView = Html.component({
  name: 'MarkdownTaskItemNodeView',
  props: Schema.Struct({ checked: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => TaskItemComponent(h, { checked: h.props.checked }),
})

const FrontmatterNodeWithView = FrontmatterNode.extend({
  addNodeView() {
    return effectNodeViewRenderer({
      component: FrontmatterBlock,
      propsOf: (node) => ({ data: (node.attrs.data ?? {}) as Record<string, unknown> }),
    })
  },
})

export const MarkdownViewerProps = Schema.Struct({
  content: Schema.String,
  className: Schema.optional(Schema.String),
  comments: Schema.optional(opaque<CommentData[]>()),
  blockComments: Schema.optional(opaque<ExternalBlockComment[]>()),
  hideCommentGutter: Schema.optional(Schema.Boolean),
  compactCommentGutter: Schema.optional(Schema.Boolean),
  customLanguageRenderers: Schema.optional(opaque<CustomLanguageRenderersUi>()),
})

export const MarkdownViewerModel = Schema.Struct({
  editor: opaque<Editor | null>(),
})

export const MarkdownViewerMessage = UiSchema.TaggedEnum({
  CreatedEditor: { editor: opaque<Editor>() },
  ChangedSelection: { info: opaque<SelectionInfo | null>() },
  ClickedComment: { info: opaque<CommentClickInfo>() },
  ClickedBlock: { info: opaque<BlockClickInfo>() },
  ChangedCommentBlockHover: { info: opaque<CommentBlockHoverInfo | null>() },
  ChangedGutterItemHover: { info: opaque<GutterItemInfo | null>() },
  ClickedGutterItem: { info: opaque<GutterItemInfo>() },
})

// What the React props did: `editorRef` is `CreatedEditor`, each `on*` callback its event of the same name.
export const MarkdownViewerEvents = UiSchema.TaggedEnum({
  CreatedEditor: { editor: opaque<Editor>() },
  ChangedSelection: { info: opaque<SelectionInfo | null>() },
  ClickedComment: { info: opaque<CommentClickInfo>() },
  ClickedBlock: { info: opaque<BlockClickInfo>() },
  ChangedCommentBlockHover: { info: opaque<CommentBlockHoverInfo | null>() },
  ChangedGutterItemHover: { info: opaque<GutterItemInfo | null>() },
  ClickedGutterItem: { info: opaque<GutterItemInfo>() },
})

type EditorMessage = typeof MarkdownViewerMessage.Type

interface HostArgs {
  readonly content: string
  readonly comments: CommentData[] | undefined
  readonly blockComments: ExternalBlockComment[] | undefined
  readonly customLanguageRenderers: CustomLanguageRenderersUi | undefined
}

const selectionInfoOf = (editor: CoreEditor, content: string): SelectionInfo | null => {
  const { from, to, empty } = editor.state.selection
  if (empty) {
    return null
  }
  const text = editor.state.doc.textBetween(from, to, ' ')
  if (text.trim().length === 0) {
    return null
  }

  // Anchor on the nearest textblock ancestor at selection start.
  let lineNumber: number | null = null
  let fromParentTextblock = false
  const resolvedStart = editor.state.doc.resolve(from)
  for (let depth = resolvedStart.depth; depth > 0; depth--) {
    const node = resolvedStart.node(depth)
    if (!node.isTextblock) {
      continue
    }
    lineNumber = findLineNumberForText(content, node.textContent)
    if (lineNumber !== null) {
      fromParentTextblock = true
    }
    break
  }

  // Fallback: try selected text directly
  if (lineNumber === null) {
    const selectedText = text.trim()
    if (selectedText.length > 0) {
      lineNumber = findLineNumberForText(content, selectedText)
    }
  }

  // Get raw markdown line when using parent textblock fallback
  let markdownLine: string | undefined
  if (fromParentTextblock && lineNumber !== null) {
    markdownLine = getMarkdownLineAt(content, lineNumber)
  }

  // Compute bounding rect from ProseMirror coordinates
  const fromCoords = editor.view.coordsAtPos(from)
  const toCoords = editor.view.coordsAtPos(to)
  const rect = new DOMRect(
    Math.min(fromCoords.left, toCoords.left),
    Math.min(fromCoords.top, toCoords.top),
    Math.abs(toCoords.right - fromCoords.left),
    Math.max(toCoords.bottom, fromCoords.bottom) - Math.min(fromCoords.top, toCoords.top),
  )

  return { from, to, text, lineNumber, rect, markdownLine }
}

const createEditor = (
  node: HTMLElement,
  args: HostArgs,
  contentOf: () => string,
  emit: (message: EditorMessage) => void,
): Editor => {
  const { data: frontmatterData, body } = parseFrontmatter(args.content)
  const customRenderers = args.customLanguageRenderers
  const editor = new CoreEditor({
    element: node,
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      Code,
      Markdown,
      Typography,
      Image,
      Highlight,
      ArtifactSearch,
      Details,
      DetailsContent,
      DetailsSummary,
      TaskItem.extend({
        addNodeView() {
          return effectNodeViewRenderer({
            component: TaskItemNodeView,
            propsOf: (taskNode) => ({ checked: taskNode.attrs.checked as boolean }),
          })
        },
      }),
      TaskList,
      Mention,
      BlockMath,
      TableKit,
      CodeBlockLowlight.extend({
        addNodeView() {
          return effectNodeViewRenderer({
            component: CodeBlockNodeView,
            propsOf: (codeNode, decorations) => ({
              language: codeNode.attrs.language as string,
              text: codeNode.textContent,
              decorations,
              customRenderers,
            }),
          })
        },
      }).configure({ lowlight }),
      CommentMark,
      CommentGutter.configure({
        sourceMarkdown: args.content,
        onCommentClick: (info) => emit(MarkdownViewerMessage.ClickedComment({ info })),
        onBlockClick: (info) => emit(MarkdownViewerMessage.ClickedBlock({ info })),
        onCommentBlockHover: (info) => emit(MarkdownViewerMessage.ChangedCommentBlockHover({ info })),
      }),
      FrontmatterNodeWithView.configure({ data: frontmatterData }),
    ],
    content: body,
    contentType: 'markdown',
    editable: false,
    editorProps: {
      attributes: { class: 'tiptap' },
    },
    onSelectionUpdate: ({ editor: updated }) =>
      emit(MarkdownViewerMessage.ChangedSelection({ info: selectionInfoOf(updated, contentOf()) })),
  })
  // SAFETY: `@tiptap/react`'s Editor only adds React content-component fields to the core Editor, and nothing here reads them.
  return editor as Editor
}

// Put on the element that holds the document (React's `EditorContent`): it builds the read-only editor in this node, reports it and the editor's callbacks, and applies the comments each time they change.
const HostEditor = Mount.makeStream(
  'MarkdownViewerHostEditor',
  {
    args: {
      content: Schema.String,
      comments: opaque<CommentData[] | undefined>(),
      blockComments: opaque<ExternalBlockComment[] | undefined>(),
      customLanguageRenderers: opaque<CustomLanguageRenderersUi | undefined>(),
    },
  },
  (node: HTMLElement, args, changes) =>
    Stream.callback<EditorMessage>(
      Effect.fnUntraced(function* (queue) {
        let latest: HostArgs = args
        let appliedComments: CommentData[] | undefined
        let appliedBlockComments: ExternalBlockComment[] | undefined
        const emit = (message: EditorMessage) => {
          Queue.offerUnsafe(queue, message)
        }
        const editor = yield* Effect.acquireRelease(
          Effect.sync(() => createEditor(node, args, () => latest.content, emit)),
          (created) =>
            Effect.sync(() => {
              if (!created.isDestroyed) {
                created.destroy()
              }
            }),
        )
        // Apply inline comments when they change (also clears marks for deleted comments); code blocks take no marks, so `applyComments` hands those back as external block comments.
        const syncComments = () => {
          if (!editor.view) {
            return
          }
          if (latest.comments === appliedComments && latest.blockComments === appliedBlockComments) {
            return
          }
          appliedComments = latest.comments
          appliedBlockComments = latest.blockComments
          const codeBlockComments = applyComments(editor, latest.comments ?? [])
          setExternalBlockComments(editor.view, [...(latest.blockComments ?? []), ...codeBlockComments])
        }
        emit(MarkdownViewerMessage.CreatedEditor({ editor }))
        syncComments()
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            latest = next
            syncComments()
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

// Call: `MarkdownViewer(h, { key, props: { content, comments, ... }, onEmit: { ChangedSelection: ({ info }) => ... } })`.
// Content is read when the editor is built: give the component a new `key` when `content` changes (React's `key={content}`).
export const MarkdownViewer = Html.component({
  name: 'MarkdownViewer',
  props: MarkdownViewerProps,
  model: MarkdownViewerModel,
  message: MarkdownViewerMessage,
  events: MarkdownViewerEvents,
}).make({
  init: () => ({ editor: null }),
  update: {
    CreatedEditor: ($, { editor }) => $.evolve({ editor }).emit(MarkdownViewerEvents.CreatedEditor({ editor })),
    ChangedSelection: ($, { info }) => $.emit(MarkdownViewerEvents.ChangedSelection({ info })),
    ClickedComment: ($, { info }) => $.emit(MarkdownViewerEvents.ClickedComment({ info })),
    ClickedBlock: ($, { info }) => $.emit(MarkdownViewerEvents.ClickedBlock({ info })),
    ChangedCommentBlockHover: ($, { info }) => $.emit(MarkdownViewerEvents.ChangedCommentBlockHover({ info })),
    ChangedGutterItemHover: ($, { info }) => $.emit(MarkdownViewerEvents.ChangedGutterItemHover({ info })),
    ClickedGutterItem: ($, { info }) => $.emit(MarkdownViewerEvents.ClickedGutterItem({ info })),
  },
  view: (h, model) => {
    const { props } = h
    const hideCommentGutter = props.hideCommentGutter ?? false
    const compactCommentGutter = props.compactCommentGutter ?? false
    return h.div
      .class(
        `tiptap-comment-wrapper${hideCommentGutter ? ' tiptap-no-gutter' : ''}${compactCommentGutter ? ' tiptap-compact-gutter' : ''} ${props.className ?? ''}`,
      )
      .children(
        h.div.onMount(
          HostEditor({
            content: props.content,
            comments: props.comments,
            blockComments: props.blockComments,
            customLanguageRenderers: props.customLanguageRenderers,
          }),
        ),
        hideCommentGutter
          ? null
          : CommentGutterOverlay(h, {
              key: 'gutter',
              props: { editor: model.editor },
              onEmit: {
                HoveredItem: (event) =>
                  MarkdownViewerMessage.ChangedGutterItemHover({
                    info: {
                      comments: event.comments,
                      lineNumber: event.lineNumber,
                      rect: new DOMRect(event.rect.x, event.rect.y, event.rect.width, event.rect.height),
                    },
                  }),
                UnhoveredItem: () => MarkdownViewerMessage.ChangedGutterItemHover({ info: null }),
                ClickedItem: (event) =>
                  MarkdownViewerMessage.ClickedGutterItem({
                    info: {
                      comments: event.comments,
                      lineNumber: event.lineNumber,
                      rect: new DOMRect(event.rect.x, event.rect.y, event.rect.width, event.rect.height),
                    },
                  }),
              },
            }),
      )
  },
})

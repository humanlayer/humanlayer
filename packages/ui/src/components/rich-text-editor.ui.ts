import { Mount, UiSchema } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import { Editor, Extension, type Content, type NodeViewRendererProps } from '@tiptap/core'
import Collaboration from '@tiptap/extension-collaboration'
import Mention from '@tiptap/extension-mention'
import Placeholder from '@tiptap/extension-placeholder'
import { PluginKey } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import { Effect, Exit, Fiber, Queue, Schema, Scope, Stream } from 'effect'
import type { Awareness } from 'y-protocols/awareness'
import type * as Y from 'yjs'
import z from 'zod/v4'

import { opaque } from '../effect-ui/opaque'
import type { CollaborationIdentity } from '../lib/collaboration-colors'
import { dragCarriesFiles } from '../lib/dropped-files'
import { responseEditorCarets, responseEditorCaretsKey } from '../lib/response-editor-carets'
import { matchSlashCommands } from '../lib/slash-command-match'
import { cn } from '../lib/utils'
import { FileMentionNode } from './file-mention-node.ui'
import { SlashCommandList, slashCommandListHandlesKey } from './slash-command-list.ui'
import type { SlashCommand } from './slash-command-list.ui'

// Re-export SlashCommand for convenience
export type { SlashCommand } from './slash-command-list.ui'

export interface RichTextEditorRef {
  editor: Editor | null
  focus: () => void
  focusEnd: () => void
  blur: () => void
  blurImmediately: () => void
}

export interface CollaborationUser {
  memberId: string
}

export type RichTextEditorBinding =
  | { mode?: 'local'; value: Content | null; onChange: (value: Content) => void }
  | {
      mode: 'collaborative'
      document: Y.Doc
      fragment: 'response'
      awareness: Awareness
      localUser: CollaborationUser
      identities?: ReadonlyMap<string, CollaborationIdentity>
      value?: never
      onChange?: never
    }

export interface RichTextEditorOptions {
  ariaLabel?: string
  placeholder?: string
  disabled?: boolean
  className?: string
  slashCommands?: SlashCommand[]
  /** Show hint in slash command list that other skills may be available */
  showSkillsHint?: boolean
  /** Suggestion config for @-mention file/artifact autocomplete. When provided, enables @ trigger. */
  fileMentionSuggestion?: {
    render: () => {
      onStart: (props: any) => void
      onUpdate: (props: any) => void
      onExit: () => void
      onKeyDown: (props: { event: KeyboardEvent }) => boolean
    }
  }
  onSubmit?: () => void
  /**
   * Which key gesture invokes `onSubmit`. Defaults to `'mod+enter'`, the current behavior.
   * With `'enter'`, plain Enter submits, Shift+Enter still inserts a hard break, and open
   * slash/mention suggestion menus still consume Enter before submit. Mod-Enter submits
   * in both modes.
   */
  submitShortcut?: 'enter' | 'mod+enter'
  onFocus?: () => void
  onBlur?: () => void
  /** Intercept Escape key. Return true to prevent the default blur behavior. */
  onEscape?: () => boolean
  /** Callback when files are pasted (e.g., images from clipboard) */
  onFilePaste?: (files: File[]) => void
  /** Focus the editor when it is created (mount), placing the cursor at the start or end. */
  autoFocus?: 'start' | 'end'
}

export const SlashCommandSchema: z.ZodType<SlashCommand> = z.object({
  name: z.string(),
  source: z.enum(['local', 'global', 'bundled']),
  description: z.string().optional(),
  insertText: z.string().optional(),
  startOfMessageOnly: z.boolean().optional(),
})

const SLASH_MENU_MIN_WIDTH = 450
const SLASH_MENU_MAX_WIDTH = 960
const SLASH_MENU_VIEWPORT_MARGIN = 16

interface SlashMenuHorizontalStyle {
  left: number | 'auto'
  right: number | 'auto'
  minWidth: number
  maxWidth: number
}

export function getSlashMenuHorizontalStyle(triggerLeft: number, viewportWidth: number): SlashMenuHorizontalStyle {
  const viewportWidthWithinMargins = Math.max(0, viewportWidth - SLASH_MENU_VIEWPORT_MARGIN * 2)
  const anchor = Math.min(
    Math.max(triggerLeft, SLASH_MENU_VIEWPORT_MARGIN),
    viewportWidth - SLASH_MENU_VIEWPORT_MARGIN,
  )
  const spaceLeft = anchor - SLASH_MENU_VIEWPORT_MARGIN
  const spaceRight = viewportWidth - anchor - SLASH_MENU_VIEWPORT_MARGIN

  if (spaceRight < SLASH_MENU_MIN_WIDTH && spaceLeft < SLASH_MENU_MIN_WIDTH) {
    return {
      left: SLASH_MENU_VIEWPORT_MARGIN,
      right: 'auto',
      minWidth: Math.min(SLASH_MENU_MIN_WIDTH, viewportWidthWithinMargins),
      maxWidth: Math.min(SLASH_MENU_MAX_WIDTH, viewportWidthWithinMargins),
    }
  }

  const opensLeft = spaceRight < SLASH_MENU_MIN_WIDTH && spaceLeft > spaceRight
  const availableWidth = opensLeft ? spaceLeft : spaceRight

  return {
    left: opensLeft ? 'auto' : anchor,
    right: opensLeft ? viewportWidth - anchor : 'auto',
    minWidth: Math.min(SLASH_MENU_MIN_WIDTH, availableWidth),
    maxWidth: Math.min(SLASH_MENU_MAX_WIDTH, availableWidth),
  }
}

const SlashPosition = Schema.Struct({
  top: Schema.Number,
  left: Schema.Number,
  direction: Schema.Literals(['up', 'down']),
})

const EditorCommand = Schema.Struct({
  id: Schema.Number,
  action: Schema.Literals(['focus', 'focusEnd', 'blur', 'blurImmediately']),
})

const SlashPick = Schema.Struct({ id: Schema.Number, command: opaque<SlashCommand>() })

const SubmitShortcut = Schema.Literals(['enter', 'mod+enter'])

// The union binding of the React props, flattened: `mode` picks which fields count.
// `submittable` and `acceptsFilePaste` stand for the React `onSubmit` and `onFilePaste` being given: the editor handles Enter and a paste of files only then.
// `onEscape` stays a callback because its answer (true: keep focus) is needed in the key handler, in the same tick.
// `command` replaces the ref handle: give a new `id` for each request and the editor runs it once; the id it mounts with is ignored.
export const RichTextEditorProps = Schema.Struct({
  mode: Schema.optional(Schema.Literals(['local', 'collaborative'])),
  value: Schema.optional(opaque<Content | null>()),
  document: Schema.optional(opaque<Y.Doc>()),
  fragment: Schema.optional(Schema.Literal('response')),
  awareness: Schema.optional(opaque<Awareness>()),
  localUser: Schema.optional(Schema.Struct({ memberId: Schema.String })),
  identities: Schema.optional(opaque<ReadonlyMap<string, CollaborationIdentity>>()),
  ariaLabel: Schema.optional(Schema.String),
  placeholder: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  class: Schema.optional(Schema.String),
  slashCommands: Schema.optional(opaque<SlashCommand[]>()),
  /** Show hint in slash command list that other skills may be available */
  showSkillsHint: Schema.optional(Schema.Boolean),
  /** Suggestion config for @-mention file/artifact autocomplete. When provided, enables @ trigger. */
  fileMentionSuggestion: Schema.optional(opaque<RichTextEditorOptions['fileMentionSuggestion']>()),
  submittable: Schema.optional(Schema.Boolean),
  submitShortcut: Schema.optional(SubmitShortcut),
  /** Intercept Escape key. Return true to prevent the default blur behavior. */
  onEscape: Schema.optional(opaque<() => boolean>()),
  acceptsFilePaste: Schema.optional(Schema.Boolean),
  /** Focus the editor when it is created (mount), placing the cursor at the start or end. */
  autoFocus: Schema.optional(Schema.Literals(['start', 'end'])),
  command: Schema.optional(EditorCommand),
})

export const RichTextEditorEvents = UiSchema.TaggedEnum({
  // Local mode only: the editor's JSON after each edit.
  Changed: { value: opaque<Content>() },
  RequestedSubmit: {},
  Focused: {},
  Blurred: {},
  PastedFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  // The tiptap editor, for the consumers that read the document or run its commands (the React `ref.editor`).
  Created: { editor: opaque<Editor>() },
})

const RichTextEditorMessage = UiSchema.TaggedEnum({
  ChangedEditorContent: { value: opaque<Content>() },
  PressedSubmitShortcut: {},
  FocusedEditor: {},
  BlurredEditor: {},
  PastedEditorFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  CreatedEditor: { editor: opaque<Editor>() },
  OpenedSlashMenu: { position: Schema.optional(SlashPosition) },
  MovedSlashMenu: { position: Schema.optional(SlashPosition) },
  ClosedSlashMenu: {},
  DismissedSlashMenu: {},
  UpdatedSlashQuery: { query: Schema.String, atStart: Schema.Boolean },
  ForwardedSlashKey: { key: Schema.String, shift: Schema.Boolean },
  PickedSlashCommand: { command: opaque<SlashCommand>() },
})

type RichTextEditorMessage = typeof RichTextEditorMessage.Type

const HostArgs = {
  mode: Schema.Literals(['local', 'collaborative']),
  value: opaque<Content | null | undefined>(),
  document: opaque<Y.Doc | undefined>(),
  awareness: opaque<Awareness | undefined>(),
  identities: opaque<ReadonlyMap<string, CollaborationIdentity> | undefined>(),
  ariaLabel: Schema.optional(Schema.String),
  className: Schema.optional(Schema.String),
  placeholder: Schema.String,
  disabled: Schema.Boolean,
  slashCommands: opaque<SlashCommand[]>(),
  fileMentionSuggestion: opaque<RichTextEditorOptions['fileMentionSuggestion']>(),
  submittable: Schema.Boolean,
  submitShortcut: SubmitShortcut,
  onEscape: opaque<(() => boolean) | undefined>(),
  acceptsFilePaste: Schema.Boolean,
  autoFocus: Schema.optional(Schema.Literals(['start', 'end'])),
  slashMenuOpen: Schema.Boolean,
  slashCommandCount: Schema.Number,
  command: Schema.optional(EditorCommand),
  pick: Schema.optional(SlashPick),
}

type HostArgs = Schema.Struct.Type<typeof HostArgs>

interface HostState {
  args: HostArgs
  slashAtStart: boolean
  pickSlashCommand: ((command: SlashCommand) => void) | undefined
  // JSON of each document the editor reported that the controlled `value` has not shown yet.
  echoes: string[]
}

const MAX_ECHOES = 100

// The slash menu opens below the caret, or above it when under 200px are left.
const slashPositionOf = (rect: DOMRect | null | undefined) => {
  if (!rect) {
    return undefined
  }
  const spaceBelow = window.innerHeight - rect.bottom
  const direction = spaceBelow < 200 ? ('up' as const) : ('down' as const)
  const top = direction === 'up' ? rect.top - 4 : rect.bottom + 4
  return { top, left: rect.left, direction }
}

const FileMentionAttrs = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  isDirectory: Schema.Boolean,
  isArtifact: Schema.Boolean,
})

type FileMentionAttrs = typeof FileMentionAttrs.Type

const FileMentionNodeView = Html.component({
  name: 'FileMentionNodeView',
  props: FileMentionAttrs,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => FileMentionNode(h, h.props),
})

const fileMentionAttrsOf = (attrs: NodeViewRendererProps['node']['attrs']): FileMentionAttrs => ({
  id: attrs.id ?? '',
  label: attrs.label ?? '',
  isDirectory: attrs.isDirectory === true,
  isArtifact: attrs.isArtifact === true,
})

let fileMentionViews = 0

// The node view `ReactNodeViewRenderer(FileMentionNode)` drew: tiptap's wrapper span holding the node's markup. `FileMentionNode` is mounted into it as its own root.
const fileMentionNodeView = ({ editor, node }: NodeViewRendererProps) => {
  const dom = document.createElement('span')
  dom.className = 'node-file-mention'
  fileMentionViews += 1
  const scope = Scope.makeUnsafe()
  let root: { readonly setProps: (props: FileMentionAttrs) => void } | undefined
  let latest = fileMentionAttrsOf(node.attrs)
  const mounting = Effect.runFork(
    BrowserHost.mountEffect(FileMentionNodeView, latest, dom, {
      head: false,
      key: `file-mention-${editor.instanceId}-${fileMentionViews}`,
    }).pipe(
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
    update: (updated: typeof node) => {
      if (updated.type !== node.type) {
        return false
      }
      latest = fileMentionAttrsOf(updated.attrs)
      root?.setProps(latest)
      return true
    },
    selectNode: () => dom.classList.add('ProseMirror-selectednode'),
    deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
    destroy: () => {
      root = undefined
      Effect.runFork(Fiber.interrupt(mounting).pipe(Effect.andThen(Scope.close(scope, Exit.void))))
    },
  }
}

const editorPropsOf = (state: HostState, send: (message: RichTextEditorMessage) => void) => ({
  handlePaste: (_view: unknown, event: ClipboardEvent) => {
    const files = Array.from(event.clipboardData?.files ?? [])
    if (files.length > 0 && state.args.acceptsFilePaste) {
      event.preventDefault()
      send(RichTextEditorMessage.PastedEditorFiles({ files }))
      return true
    }
    return false
  },
  handleDOMEvents: {
    dragover: (_view: unknown, event: DragEvent) => {
      if (dragCarriesFiles(event.dataTransfer)) {
        event.preventDefault()
        return true
      }
      return false
    },
    drop: (_view: unknown, event: DragEvent) => {
      // Prevent ProseMirror from processing file drops;
      // the parent wrapper div handles the actual upload. WebKitGTK sends
      // files as `text/uri-list`, which ProseMirror would otherwise paste
      // in as a file:// link.
      if (dragCarriesFiles(event.dataTransfer)) {
        return true
      }
      return false
    },
  },
  attributes: {
    ...(state.args.ariaLabel ? { 'aria-label': state.args.ariaLabel } : {}),
    spellcheck: 'false',
    autocorrect: 'off',
    autocomplete: 'off',
    autocapitalize: 'off',
    class: cn(
      'prose prose-sm max-w-none focus:outline-none min-h-[2.5rem] max-h-[50vh] overflow-y-auto p-3',
      'text-foreground',
      state.args.className,
    ),
  },
})

const createEditor = (node: HTMLElement, state: HostState, send: (message: RichTextEditorMessage) => void) => {
  const initial = state.args
  const collaborative = initial.mode === 'collaborative'
  const fileMentionSuggestion = initial.fileMentionSuggestion
  const placeholder = () => state.args.placeholder

  const KeyboardShortcuts = Extension.create({
    name: 'keyboardShortcuts',
    addKeyboardShortcuts() {
      return {
        'Mod-Enter': () => {
          if (state.args.submittable) {
            send(RichTextEditorMessage.PressedSubmitShortcut())
          }
          return true
        },
        // Plain Enter submits only when the caller opts in. Open slash/mention
        // suggestion menus consume Enter first: TipTap registers the suggestion
        // plugins ahead of this keymap (extension arrays are reversed when plugins
        // are collected), so their handleKeyDown wins while a menu is open.
        Enter: () => {
          if (state.args.submitShortcut !== 'enter' || !state.args.submittable) {
            return false
          }
          send(RichTextEditorMessage.PressedSubmitShortcut())
          return true
        },
        'Shift-Enter': () => this.editor.chain().setHardBreak().scrollIntoView().run(),
        Escape: () => {
          if (state.args.onEscape?.()) {
            return true
          }
          this.editor.commands.blur()
          return true
        },
      }
    },
  })

  const collaboration =
    initial.mode === 'collaborative' && initial.document && initial.awareness
      ? [
          Collaboration.configure({ document: initial.document, field: 'response' }),
          responseEditorCarets(initial.awareness, () => state.args.identities ?? new Map()),
        ]
      : []

  return new Editor({
    element: node,
    extensions: [
      StarterKit.configure({
        heading: false,
        bold: false,
        italic: false,
        strike: false,
        code: false,
        codeBlock: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        blockquote: false,
        horizontalRule: false,
        dropcursor: false,
        link: false,
        undoRedo: collaborative ? false : {},
      }),
      ...collaboration,
      KeyboardShortcuts,
      Placeholder.configure({ placeholder }),
      Mention.configure({
        HTMLAttributes: {
          class: 'mention',
        },
        // Don't prepend trigger char since label already includes it
        renderLabel: ({ node }) => node.attrs.label ?? node.attrs.id,
        suggestion: {
          char: '/',
          startOfLine: false,
          // Trigger anywhere the slash starts a word: at the start of the input or
          // after whitespace. This keeps the menu out of file paths like `src/components`,
          // where the slash sits mid-word.
          allowedPrefixes: [' ', '\n'],
          // Runs before `items` in the same update, and unlike `items` it receives the
          // range, so this is where the start-of-message position is captured.
          allow: ({ range }) => {
            state.slashAtStart = range.from === 1
            return true
          },
          items: ({ query }) => {
            const atStartOfMessage = state.slashAtStart
            send(RichTextEditorMessage.UpdatedSlashQuery({ query, atStart: atStartOfMessage }))
            return matchSlashCommands(state.args.slashCommands, query, { atStartOfMessage })
          },
          render: () => ({
            onStart: (props) => {
              state.pickSlashCommand = (command) => props.command({ ...command, id: command.name, label: command.name })
              send(RichTextEditorMessage.OpenedSlashMenu({ position: slashPositionOf(props.clientRect?.()) }))
            },
            onUpdate: (props) => {
              state.pickSlashCommand = (command) => props.command({ ...command, id: command.name, label: command.name })
              send(RichTextEditorMessage.MovedSlashMenu({ position: slashPositionOf(props.clientRect?.()) }))
            },
            onExit: () => {
              state.pickSlashCommand = undefined
              send(RichTextEditorMessage.ClosedSlashMenu())
            },
            onKeyDown: ({ event }) => {
              if (event.key === 'Escape') {
                send(RichTextEditorMessage.DismissedSlashMenu())
                return true
              }
              // The list takes the keys it navigates with, while it is open and has rows.
              if (!state.args.slashMenuOpen || !slashCommandListHandlesKey(state.args.slashCommandCount, event.key)) {
                return false
              }
              event.preventDefault()
              send(RichTextEditorMessage.ForwardedSlashKey({ key: event.key, shift: event.shiftKey }))
              return true
            },
          }),
          command: ({ editor, range, props }) => {
            const command = SlashCommandSchema.safeParse(props)
            if (!command.success) {
              return
            }
            const cmd = command.data
            // id: canonical command (used for submission via renderText)
            // label: display name (shown in badge via renderLabel)
            const id = cmd.insertText ?? cmd.name
            const label = cmd.name
            editor
              .chain()
              .focus()
              .deleteRange(range)
              .insertContent([
                { type: 'mention', attrs: { id, label } },
                { type: 'text', text: ' ' },
              ])
              .run()
          },
        },
      }),
      Mention.extend({
        name: 'file-mention',
        addProseMirrorPlugins() {
          return fileMentionSuggestion ? (this.parent?.() ?? []) : []
        },
        addAttributes() {
          return {
            id: { default: null },
            label: { default: null },
            isDirectory: { default: false },
            isArtifact: { default: false },
          }
        },
        addNodeView() {
          return fileMentionNodeView
        },
        renderText({ node }) {
          return node.attrs.id ?? ''
        },
      }).configure({
        HTMLAttributes: {
          class: 'mention',
        },
        renderLabel: ({ node }) => node.attrs.label ?? node.attrs.id,
        suggestion: {
          pluginKey: new PluginKey('fileMention'),
          char: '@',
          startOfLine: false,
          allowSpaces: false,
          allowedPrefixes: [' ', '\n'],
          ...fileMentionSuggestion,
        },
      }),
    ],
    content: collaborative ? '' : initial.value,
    onUpdate: ({ editor }) => {
      if (collaborative) {
        return
      }
      const value = editor.getJSON()
      state.echoes.push(JSON.stringify(value))
      if (state.echoes.length > MAX_ECHOES) {
        state.echoes.shift()
      }
      send(RichTextEditorMessage.ChangedEditorContent({ value }))
    },
    autofocus: initial.autoFocus ?? false,
    editable: !initial.disabled,
    onFocus: () => send(RichTextEditorMessage.FocusedEditor()),
    onBlur: () => send(RichTextEditorMessage.BlurredEditor()),
    editorProps: editorPropsOf(state, send),
  })
}

// What React's `useEditor` and the commit-time sync did, in one mount (an element takes one): create the tiptap editor in the host node, report what it does, and follow the args.
const HostRichTextEditor = Mount.makeStream('HostRichTextEditor', { args: HostArgs }, (node: HTMLElement, args, changes) =>
  Stream.callback<RichTextEditorMessage>(
    Effect.fnUntraced(function* (queue) {
      const send = (message: RichTextEditorMessage) => {
        Queue.offerUnsafe(queue, message)
      }
      const state: HostState = { args, slashAtStart: true, pickSlashCommand: undefined, echoes: [] }
      const editor = yield* Effect.acquireRelease(
        Effect.sync(() => {
          const created = createEditor(node, state, send)
          // React's `useEditor` called `setOptions` on its first re-render, which drops the role tiptap gives the view at creation.
          created.setOptions({ editorProps: editorPropsOf(state, send) })
          return created
        }),
        (created) => Effect.sync(() => created.destroy()),
      )
      send(RichTextEditorMessage.CreatedEditor({ editor }))

      let handledCommandId = args.command?.id ?? -1
      let handledPickId = args.pick?.id ?? -1
      let initialArgs = true

      yield* Stream.runForEach(changes, (next) =>
        Effect.sync(() => {
          const previous = state.args
          state.args = next
          if (initialArgs) {
            initialArgs = false
            return
          }
          const collaborative = next.mode === 'collaborative'
          if (previous.identities !== next.identities && collaborative) {
            editor.view.dispatch(editor.state.tr.setMeta(responseEditorCaretsKey, true))
          }
          if (editor.isEditable === next.disabled) {
            editor.setEditable(!next.disabled)
          }
          if (previous.ariaLabel !== next.ariaLabel || previous.className !== next.className) {
            editor.setOptions({ editorProps: editorPropsOf(state, send) })
          }
          if (!collaborative && next.value !== undefined) {
            const json = JSON.stringify(next.value)
            const echo = state.echoes.indexOf(json)
            if (echo >= 0) {
              // The document the editor reported comes back as the value: nothing to apply.
              state.echoes.splice(0, echo + 1)
            } else if (json !== JSON.stringify(editor.getJSON())) {
              state.echoes.length = 0
              editor.commands.setContent(next.value)
            }
          }
          if (previous.placeholder !== next.placeholder && editor.isEmpty) {
            editor.commands.selectAll()
          }
          if (next.command !== undefined && next.command.id !== handledCommandId) {
            handledCommandId = next.command.id
            switch (next.command.action) {
              case 'focus':
                editor.commands.focus()
                break
              case 'focusEnd':
                editor.commands.focus('end')
                break
              case 'blur':
                editor.commands.blur()
                break
              case 'blurImmediately':
                editor.view.dom.blur()
                break
            }
          }
          if (next.pick !== undefined && next.pick.id !== handledPickId) {
            handledPickId = next.pick.id
            // Use the stored suggestion props to properly trigger the command
            // This ensures the typed text (e.g., "/res") gets replaced
            state.pickSlashCommand?.(next.pick.command)
          }
        }),
      ).pipe(Effect.forkScoped)
    }),
  ),
)

const px = (value: string | number | undefined) => (typeof value === 'number' ? `${value}px` : (value ?? 'auto'))

// Draw it as `RichTextEditor(h, { props: { value, placeholder, slashCommands, submittable, ... }, onEmit: { Changed: ({ value }) => msg, RequestedSubmit: () => msg, ... } })`.
// The slash menu is drawn in place as a top-layer popover, where React portalled it to the body.
export const RichTextEditor = Html.component({
  name: 'UiRichTextEditor',
  props: RichTextEditorProps,
  model: Schema.Struct({
    slashMenuOpen: Schema.Boolean,
    slashTop: Schema.Number,
    slashLeft: Schema.Number,
    slashDirection: Schema.Literals(['up', 'down']),
    slashQuery: Schema.String,
    // Whether the open slash trigger is the first character of the message. Some commands
    // are only valid there.
    slashAtStart: Schema.Boolean,
    keyId: Schema.Number,
    keyPress: Schema.optional(Schema.Struct({ id: Schema.Number, key: Schema.String, shift: Schema.Boolean })),
    pickId: Schema.Number,
    pick: Schema.optional(SlashPick),
  }),
  message: RichTextEditorMessage,
  events: RichTextEditorEvents,
}).make({
  init: () => ({
    slashMenuOpen: false,
    slashTop: 0,
    slashLeft: 0,
    slashDirection: 'down',
    slashQuery: '',
    slashAtStart: true,
    keyId: 0,
    pickId: 0,
  }),
  update: {
    ChangedEditorContent: ($, { value }) => $.emit(RichTextEditorEvents.Changed({ value })),
    PressedSubmitShortcut: ($) => $.emit(RichTextEditorEvents.RequestedSubmit()),
    FocusedEditor: ($) => $.emit(RichTextEditorEvents.Focused()),
    BlurredEditor: ($) => $.emit(RichTextEditorEvents.Blurred()),
    PastedEditorFiles: ($, { files }) => $.emit(RichTextEditorEvents.PastedFiles({ files })),
    CreatedEditor: ($, { editor }) => $.emit(RichTextEditorEvents.Created({ editor })),
    OpenedSlashMenu: ($, { position }) =>
      $.evolve({
        slashMenuOpen: true,
        slashTop: (top) => position?.top ?? top,
        slashLeft: (left) => position?.left ?? left,
        slashDirection: (direction) => position?.direction ?? direction,
      }),
    MovedSlashMenu: ($, { position }) =>
      $.evolve({
        slashTop: (top) => position?.top ?? top,
        slashLeft: (left) => position?.left ?? left,
        slashDirection: (direction) => position?.direction ?? direction,
      }),
    ClosedSlashMenu: ($) => $.evolve({ slashMenuOpen: false, slashQuery: '' }),
    DismissedSlashMenu: ($) => $.evolve({ slashMenuOpen: false }),
    UpdatedSlashQuery: ($, { query, atStart }) => $.evolve({ slashQuery: query, slashAtStart: atStart }),
    ForwardedSlashKey: ($, { key, shift }) =>
      $.evolve({ keyId: $.model.keyId + 1, keyPress: { id: $.model.keyId + 1, key, shift } }),
    PickedSlashCommand: ($, { command }) =>
      $.evolve({ slashMenuOpen: false, pickId: $.model.pickId + 1, pick: { id: $.model.pickId + 1, command } }),
  },
  view: (h, model) => {
    const {
      mode,
      value,
      document,
      awareness,
      identities,
      ariaLabel,
      placeholder = 'Type your message...',
      disabled = false,
      class: className,
      slashCommands = [],
      showSkillsHint = false,
      fileMentionSuggestion,
      submittable = false,
      submitShortcut = 'mod+enter',
      onEscape,
      acceptsFilePaste = false,
      autoFocus,
      command,
    } = h.props
    // Filter commands based on query
    const filteredCommands = matchSlashCommands(slashCommands, model.slashQuery, {
      atStartOfMessage: model.slashAtStart,
    })

    const horizontal = getSlashMenuHorizontalStyle(model.slashLeft, window.innerWidth)
    const up = model.slashDirection === 'up'

    return h.div.class('relative').children(
      h.div.class(cn(disabled && 'opacity-50 cursor-not-allowed')).onMount(
        HostRichTextEditor({
          mode: mode ?? 'local',
          value,
          document,
          awareness,
          identities,
          ariaLabel,
          className,
          placeholder,
          disabled,
          slashCommands,
          fileMentionSuggestion,
          submittable,
          submitShortcut,
          onEscape,
          acceptsFilePaste,
          autoFocus,
          slashMenuOpen: model.slashMenuOpen,
          slashCommandCount: filteredCommands.length,
          command,
          pick: model.pick,
        }),
      ),
      model.slashMenuOpen
        ? h.div
            .class('ui-portal fixed z-50 w-max overflow-visible bg-popover border rounded-md shadow-lg')
            .popover('manual', true)
            .style({
              top: up ? 'auto' : px(model.slashTop),
              bottom: up ? px(window.innerHeight - model.slashTop) : 'auto',
              left: px(horizontal.left),
              right: px(horizontal.right),
              minWidth: px(horizontal.minWidth),
              maxWidth: px(horizontal.maxWidth),
            })
            .children(
              SlashCommandList(h, {
                props: { commands: filteredCommands, showSkillsHint, keyPress: model.keyPress },
                onEmit: { Selected: ({ command: selected }) => RichTextEditorMessage.PickedSlashCommand({ command: selected }) },
              }),
            )
        : null,
    )
  },
})

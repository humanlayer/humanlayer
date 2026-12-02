import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { type FileTreeSortComparator, FileTree as PierreFileTree } from '@pierre/trees'
import { Effect, Queue, Schema, Stream } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { toFileTreePaths } from '../../lib/file-tree-paths'
import type { DiffFileTreeItem } from './diff-file-tree.types'

type TreeThemeStyle = Record<`--${string}`, string | number>

export const TREE_THEME_STYLE: TreeThemeStyle = {
  '--trees-bg-override': 'transparent',
  '--trees-bg-muted-override': 'color-mix(in srgb, var(--terminal-fg) 6%, transparent)',
  '--trees-selected-bg-override': 'color-mix(in srgb, var(--terminal-accent) 14%, transparent)',
  '--trees-selected-fg-override': 'var(--terminal-fg)',
  '--trees-fg-override': 'var(--terminal-fg-dim)',
  '--trees-fg-muted-override': 'var(--terminal-fg-dim)',
  '--trees-accent-override': 'var(--terminal-accent)',
  '--trees-focus-ring-width-override': '0px',
  '--trees-selected-focused-border-color-override': 'var(--terminal-accent)',
  '--trees-border-radius-override': '0px',
  '--trees-font-family-override': 'inherit',
}

export const TREE_FOCUSED_ROW_CSS = `
button[data-type='item'][data-item-focused='true'] {
  background-color: var(--trees-bg-muted);
  --truncate-marker-background-overlay-color: var(--trees-bg-muted);
}
`

export function getDiffFileTreeMessage(
  status: 'loading' | 'ready' | 'unavailable',
  fileCount: number,
  error?: Error | null,
): string | null {
  if (error) return 'Diffs could not be loaded.'
  if (status === 'loading') return 'Loading changed files...'
  if (status === 'unavailable') return 'Diffs are unavailable for this task workspace.'
  if (fileCount === 0) return 'No changed files.'
  return null
}

export function uniqueFilesByPath(files: readonly DiffFileTreeItem[]): DiffFileTreeItem[] {
  const paths = new Set<string>()
  return files.filter((file) => {
    if (paths.has(file.path)) return false
    paths.add(file.path)
    return true
  })
}

/**
 * Orders the rows by where each file sits in the caller's list.
 *
 * On the initial build the library sorts the flat path list it was given, which holds
 * files only, and then creates each directory where its first file lands — so ranking
 * the files is what places the folders: the folder holding the newest change leads. A
 * later mutation does pass directory entries, spelled with a trailing slash, so every
 * ancestor prefix is ranked too and takes the position of its earliest file.
 */
export function givenOrderComparator(paths: readonly string[]): FileTreeSortComparator {
  const ranks = new Map<string, number>()
  paths.forEach((path, index) => {
    const segments = path.split('/')
    for (let depth = 1; depth <= segments.length; depth++) {
      const prefix = segments.slice(0, depth).join('/')
      const current = ranks.get(prefix)
      if (current === undefined || index < current) ranks.set(prefix, index)
    }
  })
  const rankOf = (path: string) => ranks.get(path) ?? ranks.get(path.replace(/\/$/, '')) ?? Number.MAX_SAFE_INTEGER
  return (left, right) => rankOf(left.path) - rankOf(right.path) || (left.basename < right.basename ? -1 : 1)
}

const GitStatusSchema = Schema.Literals(['added', 'deleted', 'ignored', 'modified', 'renamed', 'untracked'])

export const DiffFileTreeItemSchema = Schema.Struct({
  path: Schema.String,
  status: GitStatusSchema,
  openCommentCount: Schema.optional(Schema.Number),
})

// What the React `DiffFileTreeHandle` methods did. A parent cannot call a child, so it passes the next one as a prop:
// `{ id, action }` runs once per new `id` (give each request a fresh, larger one). The tree ignores the command it mounts with.
export const DiffFileTreeAction = Schema.Literals([
  'focusFirst',
  'focusLast',
  'focusNext',
  'focusPrevious',
  'collapseFocused',
  'expandFocused',
  'focusNextSiblingDirectory',
  'focusPreviousSiblingDirectory',
  'openFocusedFile',
])
export type DiffFileTreeAction = typeof DiffFileTreeAction.Type

export const DiffFileTreeCommand = Schema.Struct({ id: Schema.Number, action: DiffFileTreeAction })

const DiffFileTreeOrder = Schema.Literals(['path', 'given'])
const DiffFileTreeStyle = Schema.Record(Schema.String, Schema.String)

const TreeConfig = Schema.Struct({
  files: Schema.Array(DiffFileTreeItemSchema),
  selectedPath: Schema.NullOr(Schema.String),
  order: DiffFileTreeOrder,
  style: DiffFileTreeStyle,
})
type TreeConfig = typeof TreeConfig.Type

type TreeResult =
  | { readonly kind: 'selected'; readonly path: string }
  | { readonly kind: 'opened'; readonly path: string }

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)

// The vanilla core of `@pierre/trees` (`FileTree` model plus its `<file-tree-container>` host), driven as `useFileTree` + `<FileTree>` drove it.
const openTree = (node: HTMLElement, config: TreeConfig, emit: (result: TreeResult) => void) => {
  const { files } = config
  // The tree names a file row by its tree path, which differs from the file's own path only when another file uses that path as a folder.
  const treePaths = toFileTreePaths(files.map((file) => file.path))
  const filePaths = new Map([...treePaths].map(([path, treePath]) => [treePath, path]))
  const paths = [...filePaths.keys()]
  const treePathOf = (path: string) => treePaths.get(path) ?? path
  const commentCounts = new Map(files.map((file) => [treePathOf(file.path), file.openCommentCount ?? 0]))
  const selectedTreePath = config.selectedPath ? treePaths.get(config.selectedPath) : undefined
  const density = files.length < 20 ? 'relaxed' : files.length <= 40 ? 'default' : 'compact'
  const model = new PierreFileTree({
    paths,
    unsafeCSS: TREE_FOCUSED_ROW_CSS,
    density,
    sort: config.order === 'given' ? givenOrderComparator(paths) : 'default',
    gitStatus: files.map((file) => ({ path: treePathOf(file.path), status: file.status })),
    renderRowDecoration: ({ row }) => {
      if (row.kind !== 'file') {
        return null
      }
      const count = commentCounts.get(row.path) ?? 0
      return count > 0
        ? { text: String(count), title: `${count} open ${count === 1 ? 'comment' : 'comments'}` }
        : null
    },
    initialExpansion: 'open',
    initialSelectedPaths: selectedTreePath ? [selectedTreePath] : undefined,
    flattenEmptyDirectories: true,
    onSelectionChange: (selected) => {
      const selectedFile = selected.map((path) => filePaths.get(path)).find((path) => path !== undefined)
      if (selectedFile) {
        emit({ kind: 'selected', path: selectedFile })
      }
    },
  })

  const host = document.createElement('file-tree-container')
  host.style.setProperty('--trees-item-height', `${String(model.getItemHeight())}px`)
  host.style.setProperty('--trees-density-override', String(model.getDensityFactor()))
  for (const [name, value] of Object.entries(TREE_THEME_STYLE)) {
    host.style.setProperty(name, String(value))
  }
  host.style.setProperty('height', '100%')
  for (const [name, value] of Object.entries(config.style)) {
    host.style.setProperty(name.startsWith('--') ? name : kebab(name), value)
  }
  node.appendChild(host)
  model.render({ fileTreeContainer: host })

  const getTreeShadowRoot = () => host.shadowRoot
  const treeHasDomFocus = () => {
    const shadowRoot = getTreeShadowRoot()
    // Keyboard focus must be inside the shadow root before model focus is rendered as the focused-row treatment.
    return shadowRoot ? shadowRoot.activeElement !== null : true
  }
  const focusCurrentRowInDom = () => {
    const path = model.getFocusedPath()
    if (!path) {
      return
    }
    const rows = getTreeShadowRoot()?.querySelectorAll<HTMLElement>("button[data-type='item']") ?? []
    for (const row of rows) {
      if (row.dataset.itemPath !== path) {
        continue
      }
      row.focus({ preventScroll: true })
      return
    }
  }
  const focusFirstWhenTreeDoesNotOwnDomFocus = (): boolean => {
    if (treeHasDomFocus()) {
      return false
    }
    model.focusFirstItem()
    focusCurrentRowInDom()
    return true
  }
  const focusSiblingDirectory = (direction: 1 | -1) => {
    const rows = model.getVisibleRows(0, model.getVisibleCount() - 1)
    const focused = rows[model.getFocusedIndex()]
    const directory =
      focused?.kind === 'directory' ? focused : rows.find((row) => row.path === focused?.ancestorPaths.at(-1))
    if (!directory) {
      return
    }
    const parentPath = directory.ancestorPaths.at(-1)
    for (let index = directory.index + direction; index >= 0 && index < rows.length; index += direction) {
      const candidate = rows[index]
      if (candidate?.kind !== 'directory' || candidate.ancestorPaths.at(-1) !== parentPath) {
        continue
      }
      model.scrollToPath(candidate.path, { focus: true, offset: 'nearest' })
      focusCurrentRowInDom()
      return
    }
  }

  const run = (action: DiffFileTreeAction) => {
    switch (action) {
      case 'focusFirst':
        model.focusFirstItem()
        focusCurrentRowInDom()
        return
      case 'focusLast':
        model.focusLastItem()
        focusCurrentRowInDom()
        return
      case 'focusNext':
        if (focusFirstWhenTreeDoesNotOwnDomFocus()) {
          return
        }
        model.focusNextItem()
        focusCurrentRowInDom()
        return
      case 'focusPrevious':
        if (focusFirstWhenTreeDoesNotOwnDomFocus()) {
          return
        }
        model.focusPreviousItem()
        focusCurrentRowInDom()
        return
      case 'collapseFocused': {
        const item = model.getFocusedItem()
        if (item && 'collapse' in item) {
          item.collapse()
        }
        return
      }
      case 'expandFocused': {
        const item = model.getFocusedItem()
        if (item && 'expand' in item) {
          item.expand()
        }
        return
      }
      case 'focusNextSiblingDirectory':
        focusSiblingDirectory(1)
        return
      case 'focusPreviousSiblingDirectory':
        focusSiblingDirectory(-1)
        return
      case 'openFocusedFile': {
        const path = filePaths.get(model.getFocusedPath() ?? '')
        if (path) {
          emit({ kind: 'opened', path })
        }
        return
      }
    }
  }

  const dispose = () => {
    model.unmount()
    model.cleanUp()
    host.remove()
  }

  return { run, dispose }
}

// Draws the tree into the element. The model is built from the first args, as `useFileTree` read its options once: a different tree is a new
// instance (the component below is re-keyed), so later args only carry the next command.
export const DrawFileTree = Mount.makeStream(
  'DrawFileTree',
  { args: { config: TreeConfig, command: Schema.NullOr(DiffFileTreeCommand) } },
  (node: HTMLElement, _args, changes) =>
    Stream.callback<TreeResult>(
      Effect.fnUntraced(function* (queue) {
        let tree: ReturnType<typeof openTree> | undefined
        let handledCommand: number | undefined
        yield* Effect.addFinalizer(() => Effect.sync(() => tree?.dispose()))
        yield* Stream.runForEach(changes, ({ config, command }) =>
          Effect.sync(() => {
            if (tree === undefined) {
              tree = openTree(node, config, (result) => Queue.offerUnsafe(queue, result))
              handledCommand = command?.id
              return
            }
            if (command !== null && command.id !== handledCommand) {
              handledCommand = command.id
              tree.run(command.action)
            }
          }),
        ).pipe(Effect.forkScoped)
      }),
    ),
)

const ReactiveDiffFileTreeProps = Schema.Struct({
  files: Schema.Array(DiffFileTreeItemSchema),
  selectedPath: Schema.optional(Schema.NullOr(Schema.String)),
  order: Schema.optional(DiffFileTreeOrder),
  style: Schema.optional(DiffFileTreeStyle),
  command: Schema.optional(DiffFileTreeCommand),
})

export const DiffFileTreeEvents = UiSchema.TaggedEnum({
  // A file row was selected (or `openFocusedFile` ran): the workspace-relative path.
  PickedFile: { path: Schema.String },
  // `openFocusedFile` found a focused file. `PickedFile` for the same path is emitted first.
  OpenedFocusedFile: { path: Schema.String },
})

const ReactiveDiffFileTreeMessage = UiSchema.TaggedEnum({
  SelectedTreeRow: { path: Schema.String },
  OpenedFocusedRow: { path: Schema.String },
})

export const ReactiveDiffFileTree = Html.component({
  name: 'UiReactiveDiffFileTree',
  props: ReactiveDiffFileTreeProps,
  model: Schema.Null,
  message: ReactiveDiffFileTreeMessage,
  events: DiffFileTreeEvents,
  restore: false,
}).make({
  init: ($) => $.set(null),
  update: {
    SelectedTreeRow: ($, { path }) => $.emit(DiffFileTreeEvents.PickedFile({ path })),
    OpenedFocusedRow: ($, { path }) =>
      $.emit(DiffFileTreeEvents.PickedFile({ path })).emit(DiffFileTreeEvents.OpenedFocusedFile({ path })),
  },
  view: (h) => {
    const { files, selectedPath, order = 'path', style = {}, command } = h.props
    return h.div.style({ height: '100%' }).onMount(
      DrawFileTree({ config: { files, selectedPath: selectedPath ?? null, order, style }, command: command ?? null }).pipe(
        Mount.map((result) =>
          result.kind === 'selected'
            ? ReactiveDiffFileTreeMessage.SelectedTreeRow({ path: result.path })
            : ReactiveDiffFileTreeMessage.OpenedFocusedRow({ path: result.path }),
        ),
      ),
    )
  },
})

export const DiffFileTreeProps = Schema.Struct({
  /** Changed files to render as tree rows, grouped by their path segments. */
  files: Schema.Array(DiffFileTreeItemSchema),
  /** File path selected by the shared review state. */
  selectedPath: Schema.optional(Schema.NullOr(Schema.String)),
  status: Schema.optional(Schema.Literals(['loading', 'ready', 'unavailable'])),
  error: Schema.optional(Schema.NullOr(opaque<Error>())),
  /** `path` sorts folders first then alphabetical; `given` keeps the caller's order. */
  order: Schema.optional(DiffFileTreeOrder),
  style: Schema.optional(DiffFileTreeStyle),
  /** The next imperative request, in place of the React ref handle. */
  command: Schema.optional(DiffFileTreeCommand),
})

const DiffFileTreeMessage = UiSchema.TaggedEnum({
  PickedTreeFile: { path: Schema.String },
  OpenedTreeFocusedFile: { path: Schema.String },
})

// The port of `DiffFileTree`. Call: `DiffFileTree(h, { props: { files, selectedPath, status, error, order, command }, onEmit: { PickedFile: ({ path }) => msg, OpenedFocusedFile: ({ path }) => msg } })`.
// The `DiffFileTreeHandle` methods become `command`: set `{ id: n + 1, action: 'focusNext' }` (ids must grow; `openFocusedFile` answers with `OpenedFocusedFile`, which is what its `true` return meant).
export const DiffFileTree = Html.component({
  name: 'UiDiffFileTree',
  props: DiffFileTreeProps,
  model: Schema.Null,
  message: DiffFileTreeMessage,
  events: DiffFileTreeEvents,
  restore: false,
}).make({
  init: ($) => $.set(null),
  update: {
    PickedTreeFile: ($, { path }) => $.emit(DiffFileTreeEvents.PickedFile({ path })),
    OpenedTreeFocusedFile: ($, { path }) => $.emit(DiffFileTreeEvents.OpenedFocusedFile({ path })),
  },
  view: (h) => {
    const { files, selectedPath, status = 'ready', error, order = 'path', style, command } = h.props
    // Separate source rows can collapse to the same rendered path. Pierre Trees rejects duplicate paths, so the first row wins.
    const uniqueFiles = uniqueFilesByPath(files)
    const message = getDiffFileTreeMessage(status, uniqueFiles.length, error)

    if (message) {
      return h.div
        .class('flex h-full min-h-32 items-center justify-center px-5 text-center text-sm text-muted-foreground')
        .attrs({ role: error ? 'alert' : 'status' })
        .style(style ?? {})
        .children(message)
    }

    // Remounting resets expansion, scroll and focus, so the key lists the files sorted by path, never in render order.
    const treeKey = `${uniqueFiles
      .map((file) => `${file.path}\0${file.status}\0${file.openCommentCount ?? 0}`)
      .sort()
      .join('\0')}\0${selectedPath ?? ''}\0${order}`
    return ReactiveDiffFileTree(h, {
      key: treeKey,
      props: { files: uniqueFiles, selectedPath, order, style, command },
      onEmit: {
        PickedFile: ({ path }) => DiffFileTreeMessage.PickedTreeFile({ path }),
        OpenedFocusedFile: ({ path }) => DiffFileTreeMessage.OpenedTreeFocusedFile({ path }),
      },
    })
  },
})

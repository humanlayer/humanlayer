import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { TaskDiffFileRowType } from '@humanlayer/streams/diff'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { toFileTreePaths } from '@humanlayer/ui/lib/file-tree-paths'
import { FILE_TREE_DENSITY_PRESETS, FILE_TREE_TAG_NAME, FileTree } from '@pierre/trees'
import { Effect, Queue, Schema, Stream } from 'effect'

import { ResizeHandle } from '@/minimalist/components/ResizeHandle.ui'

/**
 * Pierre's tree, painted with the minimalist tokens. Custom properties reach into its shadow root.
 * The background must be opaque: Pierre hides the cut part of a long name under its "…" marker,
 * which it paints with this color, so a transparent one lets the hidden text show through.
 */
const TREE_STYLE = {
	'--trees-bg-override': 'var(--bg)',
	'--trees-bg-muted-override': 'var(--hover)',
	'--trees-selected-bg-override': 'var(--active)',
	'--trees-selected-fg-override': 'var(--fg)',
	'--trees-fg-override': 'var(--fg-2)',
	'--trees-fg-muted-override': 'var(--fg-3)',
	'--trees-accent-override': 'var(--fg)',
	'--trees-focus-ring-width-override': '0px',
	'--trees-selected-focused-border-color-override': 'var(--line-2)',
	'--trees-border-radius-override': 'var(--r-sm)',
	'--trees-font-family-override': 'var(--font)',
	'--trees-font-size-override': '12px',
	'--trees-status-added-override': 'var(--add)',
	'--trees-status-deleted-override': 'var(--del)',
	'--trees-status-modified-override': 'var(--fg-3)',
	'--trees-status-renamed-override': 'var(--warn)',
	'--trees-git-added-color-override': 'var(--add)',
	'--trees-git-deleted-color-override': 'var(--del)',
	'--trees-git-modified-color-override': 'var(--fg-2)',
	'--trees-git-renamed-color-override': 'var(--warn)',
	height: '100%',
} as const

// The host's inline style: what Pierre's React wrapper added for the density, then the tokens above.
const treeStyle = (density: { readonly itemHeight: number; readonly factor: number }) =>
	Object.entries({
		'--trees-item-height': `${density.itemHeight}px`,
		'--trees-density-override': String(density.factor),
		...TREE_STYLE,
	})
		.map(([name, value]) => `${name}: ${value}`)
		.join('; ')

const TreeRow = Schema.Struct({
	path: Schema.String,
	fileId: Schema.String,
	changeType: Schema.Literals(['modified', 'added', 'deleted', 'renamed']),
	viewed: Schema.Boolean,
	comments: Schema.Number,
})

// Pierre's tree on the host element, built once with what the element was keyed on, as the React tree was: a change
// in the files, their marks or the selection gives the element a new key, so the tree starts over. It reports the
// id of the file the user picks.
export const DrawChangedFileTree = Mount.makeStream(
	'DrawChangedFileTree',
	{ args: { rows: Schema.Array(TreeRow), selectedPath: Schema.NullOr(Schema.String), compact: Schema.Boolean } },
	(host: unknown, args) =>
		Stream.callback<string>(
			Effect.fnUntraced(function* (queue) {
				const rows = new Map(args.rows.map((row) => [row.path, row]))
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						const model = new FileTree({
							paths: [...rows.keys()],
							density: args.compact ? 'compact' : 'default',
							gitStatus: args.rows.map((row) => ({ path: row.path, status: row.changeType })),
							renderRowDecoration: ({ row }) => {
								const entry = row.kind === 'file' ? rows.get(row.path) : undefined
								if (!entry) {
									return null
								}
								if (entry.comments > 0) {
									return {
										text: String(entry.comments),
										title: `${entry.comments} open ${entry.comments === 1 ? 'comment' : 'comments'}`,
									}
								}
								return entry.viewed ? { text: '✓', title: 'Viewed' } : null
							},
							initialExpansion: 'open',
							initialSelectedPaths: args.selectedPath ? [args.selectedPath] : undefined,
							flattenEmptyDirectories: true,
							onSelectionChange: (selected) => {
								const row = selected.map((path) => rows.get(path)).find(Boolean)
								if (row) {
									Queue.offerUnsafe(queue, row.fileId)
								}
							},
						})
						if (host instanceof HTMLElement) {
							model.render({ fileTreeContainer: host })
						}
						return model
					}),
					(model) =>
						Effect.sync(() => {
							model.unmount()
							model.cleanUp()
						}),
				)
			}),
		),
)

const ChangedFileTreeProps = Schema.Struct({
	files: opaque<ReadonlyArray<TaskDiffFileRowType>>(),
	selectedId: Schema.optional(Schema.String),
	isViewed: opaque<(file: TaskDiffFileRowType) => boolean>(),
	commentCount: opaque<(file: TaskDiffFileRowType) => number>(),
})

export const ChangedFileTreeEvents = UiSchema.TaggedEnum({ Picked: { fileId: Schema.String } })

const ChangedFileTreeMessage = UiSchema.TaggedEnum({ ChangedSelection: { fileId: Schema.String } })

/**
 * The changed files as a folder tree. Picking a file selects its diff. Rebuilt when the files,
 * their marks or the selection change, which also resets folders you closed.
 * Draw it as `ChangedFileTree(h, { props: { files, selectedId, isViewed, commentCount }, onEmit: { Picked: ... } })`.
 */
export const ChangedFileTree = Html.component({
	name: 'ChangedFileTree',
	props: ChangedFileTreeProps,
	model: Schema.Struct({}),
	message: ChangedFileTreeMessage,
	events: ChangedFileTreeEvents,
}).make({
	init: () => ({}),
	update: {
		ChangedSelection: ($, { fileId }) => $.emit(ChangedFileTreeEvents.Picked({ fileId })),
	},
	view: (h) => {
		const { files, selectedId, isViewed, commentCount } = h.props
		// Two repositories can change the same path, so a task that spans them names each file by its repository too.
		const multiRepo = new Set(files.map((file) => file.repoId)).size > 1
		const pathOf = (file: TaskDiffFileRowType) => (multiRepo ? `${file.repoId}/${file.path}` : file.path)
		// A file the agent replaced with a folder of the same name gets its own row beside the folder.
		const treePaths = toFileTreePaths(files.map(pathOf))
		const rows = new Map<string, { file: TaskDiffFileRowType; viewed: boolean; comments: number }>()
		for (const file of files) {
			const path = treePaths.get(pathOf(file)) ?? pathOf(file)
			if (!rows.has(path)) {
				rows.set(path, { file, viewed: isViewed(file), comments: commentCount(file) })
			}
		}
		const selectedPath = [...rows].find(([, row]) => row.file.id === selectedId)?.[0] ?? null
		const key = [...rows]
			.map(([path, row]) => `${path}\0${row.file.changeType}\0${row.viewed}\0${row.comments}`)
			.sort()
			.concat(selectedPath ?? '')
			.join('\0')
		const compact = rows.size > 40
		const density = FILE_TREE_DENSITY_PRESETS[compact ? 'compact' : 'default']
		return h.nav
			.class('changed-file-list')
			.attrs({ 'aria-label': 'Changed files' })
			.children(
				h
					.el(FILE_TREE_TAG_NAME)
					.key(key)
					.attr('style', treeStyle(density))
					.onMount(
						DrawChangedFileTree({
							rows: [...rows].map(([path, row]) => ({
								path,
								fileId: row.file.id,
								changeType: row.file.changeType,
								viewed: row.viewed,
								comments: row.comments,
							})),
							selectedPath,
							compact,
						}).pipe(Mount.map((fileId) => ChangedFileTreeMessage.ChangedSelection({ fileId }))),
					),
				ResizeHandle(h, { props: { pane: 'changed-files', edge: 'right' } }),
			)
	},
})

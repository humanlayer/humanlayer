import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Editor, Extension, type JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Plugin } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { getVimMode, VimMode } from 'vim-prose/tiptap'

import 'vim-prose/style.css'

import { focusMainAndReleaseSpatialDomFocus } from '@/components/keyboard-focus-transfer'

export function plainTextToDocument(value: string): JSONContent {
	return {
		type: 'doc',
		content: value.split('\n').map((line) => {
			const paragraph: JSONContent = { type: 'paragraph' }
			if (line) paragraph.content = [{ type: 'text', text: line }]
			return paragraph
		}),
	}
}

export const ScratchPadVimBehavior = Extension.create({
	name: 'scratchPadVimBehavior',
	priority: 1_000,

	addKeyboardShortcuts() {
		return {
			Escape: () => {
				if (getVimMode(this.editor) !== 'normal') return false
				this.editor.view.dom.blur()
				focusMainAndReleaseSpatialDomFocus()
				return true
			},
		}
	},

	addProseMirrorPlugins() {
		return [
			new Plugin({
				props: {
					decorations(state) {
						const { $head } = state.selection
						if ($head.depth === 0) return DecorationSet.empty

						return DecorationSet.create(state.doc, [
							Decoration.node($head.before($head.depth), $head.after($head.depth), {
								class: 'scratch-pad-active-line',
							}),
						])
					},
				},
			}),
		]
	},
})

const EDITOR_CLASS =
	'h-full min-h-full whitespace-pre-wrap break-words px-2 py-1 font-mono text-sm outline-none focus:outline-none'

export const SidebarWidgetScratchPadProps = Schema.Struct({
	storageKey: Schema.String,
})

export const SidebarWidgetScratchPadEvents = UiSchema.TaggedEnum({
	RequestedCycleForward: {},
	RequestedCycleBackward: {},
})

const SidebarWidgetScratchPadMessage = UiSchema.TaggedEnum({
	ChangedVimMode: { mode: Schema.String },
	PressedCycleKey: { backward: Schema.Boolean },
})

// What `useLocalStorage(storageKey, '')` read: the JSON stored under the key, or '' when there is none.
const readStoredText = (storageKey: string): string => {
	const stored = window.localStorage.getItem(storageKey)
	if (stored === null) {
		return ''
	}
	const parsed: unknown = JSON.parse(stored)
	return typeof parsed === 'string' ? parsed : ''
}

// What `useLocalStorage`'s setter does: store the JSON and tell other `useLocalStorage` readers.
const writeStoredText = (storageKey: string, text: string): void => {
	const stringified = JSON.stringify(text)
	window.localStorage.setItem(storageKey, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key: storageKey, newValue: stringified }))
}

// Put on the tiptap host element, a child of the focus surface: it owns the editor, the stored text and the surface's `s` / `⇧S` and focus handling.
const RunScratchPadEditor = Mount.makeStream(
	'RunScratchPadEditor',
	{ args: { storageKey: Schema.String } },
	(node: HTMLElement, { storageKey }) =>
		Stream.callback<typeof SidebarWidgetScratchPadMessage.Type>(
			Effect.fnUntraced(function* (queue) {
				const surface = node.parentElement
				if (window.localStorage.getItem(storageKey) === null) {
					writeStoredText(storageKey, '')
				}
				const editor = yield* Effect.acquireRelease(
					Effect.sync(
						() =>
							new Editor({
								element: node,
								extensions: [ScratchPadVimBehavior, StarterKit, VimMode],
								content: plainTextToDocument(readStoredText(storageKey)),
								editorProps: { attributes: { 'aria-label': 'Scratch pad', class: EDITOR_CLASS } },
								onUpdate: ({ editor: updatedEditor }) => {
									writeStoredText(storageKey, updatedEditor.getText({ blockSeparator: '\n' }))
								},
							}),
					),
					(created) => Effect.sync(() => created.destroy()),
				)
				let reportedMode = 'normal'
				const reportMode = () => {
					const mode = getVimMode(editor)
					if (mode !== reportedMode) {
						reportedMode = mode
						Queue.offerUnsafe(queue, SidebarWidgetScratchPadMessage.ChangedVimMode({ mode }))
					}
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						editor.on('transaction', reportMode)
						reportMode()
						return () => editor.off('transaction', reportMode)
					}),
					(stop) => Effect.sync(stop),
				)
				if (surface === null) {
					return
				}
				// The surface listens in the capture phase so `s` never reaches the editor or the document.
				const onKeyDownCapture = (event: KeyboardEvent) => {
					if (
						event.key.toLowerCase() !== 's' ||
						getVimMode(editor) !== 'normal' ||
						event.altKey ||
						event.ctrlKey ||
						event.metaKey
					) {
						return
					}
					event.preventDefault()
					event.stopPropagation()
					Queue.offerUnsafe(
						queue,
						SidebarWidgetScratchPadMessage.PressedCycleKey({ backward: event.shiftKey }),
					)
				}
				const onFocus = (event: FocusEvent) => {
					if (event.currentTarget === event.target) {
						editor.view.focus()
					}
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => {
						surface.addEventListener('keydown', onKeyDownCapture, true)
						surface.addEventListener('focusin', onFocus)
						return () => {
							surface.removeEventListener('keydown', onKeyDownCapture, true)
							surface.removeEventListener('focusin', onFocus)
						}
					}),
					(stop) => Effect.sync(stop),
				)
			}),
		),
)

// The surface is keyed by `storageKey` in the parent: the editor loads the stored text once, when it mounts.
export const SidebarWidgetScratchPad = Html.component({
	name: 'SidebarWidgetScratchPad',
	props: SidebarWidgetScratchPadProps,
	model: Schema.Struct({ mode: Schema.String }),
	message: SidebarWidgetScratchPadMessage,
	events: SidebarWidgetScratchPadEvents,
}).make({
	init: () => ({ mode: 'normal' }),
	update: {
		ChangedVimMode: ($, { mode }) => $.evolve({ mode }),
		PressedCycleKey: ($, { backward }) =>
			$.emit(
				backward
					? SidebarWidgetScratchPadEvents.RequestedCycleBackward()
					: SidebarWidgetScratchPadEvents.RequestedCycleForward(),
			),
	},
	view: (h, model) =>
		h.div
			.attrs({ 'data-right-pane-focus-surface': 'sidebar', 'data-scratch-pad-mode': model.mode, tabindex: '-1' })
			.class('flex h-full min-h-0 flex-col gap-2 pt-1 outline-none focus-visible:outline-none')
			.children(
				h.div
					.class(
						'min-h-0 flex-1 overflow-y-auto rounded-md bg-accent/5 dark:bg-accent/5 [&_.scratch-pad-active-line]:-mx-2 [&_.scratch-pad-active-line]:bg-accent/15 [&_.scratch-pad-active-line]:px-2 [&_.vim-block-cursor]:bg-accent! [&_.vim-block-cursor]:text-accent-foreground! [&_.vim-block-cursor-eol]:bg-accent!',
					)
					.onMount(
						RunScratchPadEditor({ storageKey: h.props.storageKey }).pipe(Mount.map((message) => message)),
					),
				h.p
					.class('flex shrink-0 items-center justify-between text-xs text-muted-foreground')
					.children(
						h.span.children('Stored only on this device.'),
						h.span.class('font-mono uppercase').children(model.mode),
					),
			),
})

import { Component, Mount } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { Editor } from '@tiptap/core'
import { Effect, Queue, Stream } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { cn } from '../../lib/utils'
import { ArtifactFocusHotkeyLegend } from './ArtifactFocusHotkeyLegend.ui'

import '../../styles/tiptap.css'
import '../artifact-viewer-v2.css'

const HEADING_DISCLOSURE_SELECTOR = '.artifact-viewer-v2-heading-disclosure'

// What tiptap's `EditorContent` does on unmount: drop the node views and park the editor's DOM in a fresh element.
const detachEditor = (editor: Editor) => {
	if (editor.isDestroyed) {
		return
	}
	editor.view.setProps({ nodeViews: {} })
	try {
		const parent = editor.view.dom?.parentNode
		if (!parent) {
			return
		}
		const parked = document.createElement('div')
		parked.append(...parent.childNodes)
		editor.setOptions({ element: parked })
	} catch {
		// The editor's view was never mounted: there is nothing to reset.
	}
}

// What tiptap's `EditorContent` does on mount: move the editor's DOM into this node and build the node views for it.
const attachEditor = (node: HTMLElement, editor: Editor) => {
	const parent = !editor.isDestroyed ? editor.view.dom?.parentNode : null
	if (!parent) {
		return false
	}
	node.append(...parent.childNodes)
	editor.setOptions({ element: node })
	editor.createNodeViews()
	return true
}

// Put on the element that holds the document (React's `EditorContent`): it hosts the editor's DOM while `editor` is set, and reports the heading id of every click on a fold disclosure button inside it (React's root `onClick`; the buttons live inside the document).
const HostEditor = Mount.makeStream(
	'HostEditor',
	{ args: { editor: opaque<Editor | null>() } },
	(node: HTMLElement, _args, changes) =>
		Stream.callback<{ readonly headingId: string }>(
			Effect.fnUntraced(function* (queue) {
				let hosted: Editor | null = null
				const onClick = (event: MouseEvent) => {
					const button = event.target instanceof Element ? event.target.closest(HEADING_DISCLOSURE_SELECTOR) : null
					const headingId = button instanceof HTMLElement ? button.dataset.headingId : undefined
					if (headingId) {
						Queue.offerUnsafe(queue, { headingId })
					}
				}
				yield* Effect.acquireRelease(
					Effect.sync(() => node.addEventListener('click', onClick)),
					() =>
						Effect.sync(() => {
							node.removeEventListener('click', onClick)
							if (hosted !== null) {
								detachEditor(hosted)
								hosted = null
							}
						}),
				)
				yield* Stream.runForEach(changes, ({ editor }) =>
					Effect.sync(() => {
						if (editor === hosted) {
							return
						}
						if (hosted !== null) {
							detachEditor(hosted)
							hosted = null
						}
						if (editor !== null && attachEditor(node, editor)) {
							hosted = editor
						}
					}),
				).pipe(Effect.forkScoped)
			}),
		),
)

/**
 * Read-only TipTap document host for Artifact Viewer V2. `editor` comes from `useMarkdownViewerV2Editor` in the consuming composition; the caller chains onto the returned root. `onFoldToggle` and `onToggleFocusHotkeys` are the messages the fold buttons and the legend's toggle send.
 */
export const MarkdownViewerV2 = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly editor: Editor | null
		readonly onFoldToggle?: ((headingId: string) => Msg) | undefined
		readonly showFocusHotkeys?: boolean | undefined
		readonly focusHotkeysCollapsed?: boolean | undefined
		readonly onToggleFocusHotkeys?: (() => Msg) | undefined
		readonly class?: string | undefined
	},
) => {
	const onFoldToggle = input.onFoldToggle
	return h.div
		.class(cn('tiptap-comment-wrapper', 'tiptap-no-gutter', 'artifact-viewer-v2-markdown', input.class))
		.children(
			h.div.onMount(
				HostEditor({ editor: input.editor }).pipe(
					Mount.map(({ headingId }) => onFoldToggle?.(headingId) ?? Component.noop),
				),
			),
			input.showFocusHotkeys
				? ArtifactFocusHotkeyLegend(h, {
						collapsed: input.focusHotkeysCollapsed ?? false,
						onToggle: input.onToggleFocusHotkeys,
					})
				: null,
		)
}

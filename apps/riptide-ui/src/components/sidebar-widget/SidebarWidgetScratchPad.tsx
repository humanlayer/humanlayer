import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Extension, type JSONContent } from '@tiptap/core'
import { Plugin } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { getVimMode } from 'vim-prose/tiptap'

import 'vim-prose/style.css'

import { focusMainAndReleaseSpatialDomFocus } from '@/components/keyboard-focus-transfer'

import {
	SidebarWidgetScratchPad as SidebarWidgetScratchPadUi,
	SidebarWidgetScratchPadEvents,
} from './SidebarWidgetScratchPad.ui'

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

export function SidebarWidgetScratchPad({
	storageKey,
	onCycleForward,
	onCycleBackward,
}: {
	storageKey: string
	onCycleForward: () => void
	onCycleBackward: () => void
}) {
	return (
		<Island
			component={SidebarWidgetScratchPadUi}
			props={{ storageKey }}
			onEmit={(event) =>
				SidebarWidgetScratchPadEvents.match(event, {
					RequestedCycleBackward: onCycleBackward,
					RequestedCycleForward: onCycleForward,
				})
			}
		/>
	)
}

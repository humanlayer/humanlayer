import type { Editor } from '@tiptap/core'
import type { EditorView } from '@tiptap/pm/view'

/**
 * The editor's view while it is mounted, else null. Tiptap's `editor.view` is a stand-in that throws on most property
 * reads (`dom`, `coordsAtPos`...) before the editor mounts and after it unmounts, so a measurement that can run outside
 * that window (a resize or a prop change arriving late) must check first.
 */
export const mountedEditorView = (editor: Editor | null | undefined): EditorView | null =>
	editor !== null && editor !== undefined && editor.isInitialized && !editor.isDestroyed ? editor.view : null

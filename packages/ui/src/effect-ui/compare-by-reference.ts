import { Editor } from '@tiptap/core'
import { EditorView } from '@tiptap/pm/view'
import { Equal, Hash } from 'effect'

// Effect compares any object structurally unless it implements `Equal`/`Hash` itself. `@effect/ui` compares props and
// keys with `Equal.equals`, so a prop holding a DOM node or an editor was compared by walking its whole object graph:
// slow, wrong (two empty <div>s compared equal), and it throws when the walk reaches a cross-origin stylesheet's
// `cssRules`. These objects are identities, never values: give them reference equality and an identity hash, so two
// different instances differ at the hash check without being walked.
const compareByReference = (prototype: object) => {
	if (Hash.symbol in prototype) {
		return
	}
	Object.defineProperties(prototype, {
		[Hash.symbol]: {
			configurable: true,
			value(this: object) {
				return Hash.random(this)
			},
		},
		[Equal.symbol]: {
			configurable: true,
			value(this: object, that: unknown) {
				return this === that
			},
		},
	})
}

if (typeof EventTarget !== 'undefined') {
	// Nodes, elements, documents and windows.
	compareByReference(EventTarget.prototype)
}
if (typeof StyleSheet !== 'undefined') {
	compareByReference(StyleSheet.prototype)
}
compareByReference(Editor.prototype)
compareByReference(EditorView.prototype)

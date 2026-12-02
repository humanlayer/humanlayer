import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

const EDITABLE_SELECTOR =
	'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="searchbox"]'

export function isEditableElement(target: EventTarget | null): target is HTMLElement {
	return target instanceof HTMLElement && (target.isContentEditable || target.matches(EDITABLE_SELECTOR))
}

export function eventHasEditableTarget(event: Event): boolean {
	return event.composedPath().some(isEditableElement)
}

function deepestActiveElement(root: Document | ShadowRoot): Element | null {
	let active = root.activeElement
	while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
	return active
}

export function editableHasDomFocus(doc: Document = document): boolean {
	return isEditableElement(deepestActiveElement(doc))
}

export function subscribeToEditableFocus(onStoreChange: () => void): () => void {
	document.addEventListener('focusin', onStoreChange, true)
	document.addEventListener('focusout', onStoreChange, true)
	return () => {
		document.removeEventListener('focusin', onStoreChange, true)
		document.removeEventListener('focusout', onStoreChange, true)
	}
}

// `useEditableFocus()` as a Stream of whether an editable element holds DOM focus. Keep it in the Model from a Subscription:
//   Subscription.make('editable-focus', editableFocusStream().pipe(Stream.map(ChangedEditableFocus)))
export const editableFocusStream = (): Stream.Stream<boolean> =>
	storeStream({ subscribe: subscribeToEditableFocus, read: () => editableHasDomFocus() })

import type { Stream } from 'effect'

import { hotkeyStream, type HotkeyPress } from '@/effect-ui/hotkeys.ui'

export function isFormField(element: Element | null): boolean {
	return (
		element instanceof HTMLInputElement ||
		element instanceof HTMLTextAreaElement ||
		element instanceof HTMLSelectElement
	)
}

// `useFormFieldSubmitHotkey(onSubmit, { enabled, scope })` as a Stream: a press for plain Enter inside a non-editor
// form field (the event is prevented only then). Declare the Subscription only while the hook was `enabled`, keyed on the scope:
//   enabled && Subscription.make('form-field-submit', [scope], ([scope]) =>
//     formFieldSubmitHotkeyStream(scope).pipe(Stream.map(() => RequestedSubmit())))
export const formFieldSubmitHotkeyStream = (scope: string): Stream.Stream<HotkeyPress> =>
	hotkeyStream('enter', {
		scopes: [scope],
		enableOnFormTags: true,
		enableOnContentEditable: false,
		ignoreEventWhen: () => !isFormField(document.activeElement),
		preventDefault: true,
	})

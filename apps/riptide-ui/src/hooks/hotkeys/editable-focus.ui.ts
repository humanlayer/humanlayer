import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import { editableHasDomFocus, subscribeToEditableFocus } from './editable-focus'

// `useEditableFocus()` as a Stream of whether an editable element holds DOM focus. Keep it in the Model from a Subscription:
//   Subscription.make('editable-focus', editableFocusStream().pipe(Stream.map(ChangedEditableFocus)))
// The non-React exports (`isEditableElement`, `eventHasEditableTarget`, `editableHasDomFocus`) stay in `editable-focus.ts`.
export const editableFocusStream = (): Stream.Stream<boolean> =>
	storeStream({ subscribe: subscribeToEditableFocus, read: () => editableHasDomFocus() })

import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useUndoStore } from '@/hooks/stores/undoStore'

export const UndoNotificationHandlerMessage = UiSchema.TaggedEnum({ PressedUndoHotkey: {} })

const FLASH_CLASSES = ['!bg-accent', '!text-background'] as const
const FLASH_MILLISECONDS = 100

// The last undo entry: flash its toast button, wait, run the undo, dismiss the toast and drop the entry.
export const UndoLatest = Command.make('app/undo/UndoLatest', { args: {} }, () =>
	Effect.gen(function* () {
		const store = useUndoStore.getState()
		const { undoStack } = store
		// LIFO: the most recent entry
		const entry = undoStack[undoStack.length - 1]
		if (entry === undefined) {
			return Component.noop
		}

		const finish = Effect.sync(() => {
			void entry.onUndo()
			toast.dismiss(entry.toastId)
			store.removeUndo(entry.undoId)
		})

		const escapedToastId = CSS.escape(entry.toastId)
		const buttonElement = document.querySelector<HTMLElement>(
			`[data-toast-id="${escapedToastId}"][data-button][data-action]`,
		)
		if (buttonElement === null) {
			// Fallback: no flash, just execute
			yield* finish
			return Component.noop
		}

		const childElements = buttonElement.querySelectorAll('*')
		yield* Effect.sync(() => {
			buttonElement.classList.add(...FLASH_CLASSES)
			childElements.forEach((child) => child.classList.add('!text-background'))
		})
		yield* Effect.sleep(FLASH_MILLISECONDS)
		yield* Effect.sync(() => {
			buttonElement.classList.remove(...FLASH_CLASSES)
			childElements.forEach((child) => child.classList.remove('!text-background'))
		})
		// Execute undo after another 100ms
		yield* Effect.sleep(FLASH_MILLISECONDS)
		yield* finish
		return Component.noop
	}),
)

// Press `z` to undo the most recent archive. Draws nothing.
export const UndoNotificationHandler = Html.component({
	name: 'UndoNotificationHandler',
	model: Schema.Struct({}),
	message: UndoNotificationHandlerMessage,
}).make({
	init: () => ({}),
	update: {
		PressedUndoHotkey: ($) => $.run(UndoLatest.make({})),
	},
	view: (h) => h.text(''),
	subscriptions: () => [
		Subscription.make(
			'undo-hotkey',
			hotkeyStream('z', {
				scopes: [HOTKEY_SCOPES.ROOT],
				preventDefault: true,
				enableOnFormTags: false,
			}).pipe(Stream.map(() => UndoNotificationHandlerMessage.PressedUndoHotkey())),
		),
	],
})

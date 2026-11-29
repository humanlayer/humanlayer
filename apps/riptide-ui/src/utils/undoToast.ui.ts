import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Schema } from 'effect'

import { CodeLayerToastButtons } from '@/components/CodeLayerToastButtons.ui'
import { DismissableToastTitle } from '@/components/DismissableToastTitle.ui'

// What sonner draws for an undo toast. sonner is React, so `showUndoToast` stays in undoToast.tsx and hosts these two in Islands.

export const UndoToastTitleProps = Schema.Struct({ title: Schema.String, description: Schema.String })

export const UndoToastTitleEvents = UiSchema.TaggedEnum({ RequestedDismiss: {} })

const UndoToastTitleMessage = UiSchema.TaggedEnum({ ClickedDismiss: {} })

// The toast's title with its dismiss button; the description line is left out when it is empty.
export const UndoToastTitle = Html.component({
	name: 'UndoToastTitle',
	props: UndoToastTitleProps,
	model: Schema.Struct({}),
	message: UndoToastTitleMessage,
	events: UndoToastTitleEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedDismiss: ($) => $.emit(UndoToastTitleEvents.RequestedDismiss()),
	},
	view: (h) =>
		DismissableToastTitle(h, {
			title: [h.props.title],
			description: h.props.description ? [h.props.description] : undefined,
			onDismiss: () => UndoToastTitleMessage.ClickedDismiss(),
		}),
})

export const UndoToastActionProps = Schema.Struct({ toastId: Schema.String })

export const UndoToastActionEvents = UiSchema.TaggedEnum({ RequestedUndo: {} })

const UndoToastActionMessage = UiSchema.TaggedEnum({ ClickedUndo: {} })
type UndoToastActionMessage = typeof UndoToastActionMessage.Type

// The toast's Undo button. `data-toast-id`, `data-button` and `data-action` are what UndoNotificationHandler looks for when it flashes the button.
export const UndoToastAction = Html.component({
	name: 'UndoToastAction',
	props: UndoToastActionProps,
	model: Schema.Struct({}),
	message: UndoToastActionMessage,
	events: UndoToastActionEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedUndo: ($) => $.emit(UndoToastActionEvents.RequestedUndo()),
	},
	view: (h) => {
		const label = [
			h.span.class('flex items-center gap-1').children('Undo', KeyboardShortcut(h, { size: 'xs' }).children('Z')),
		]
		// Explicit type arguments: with no `cancel`, the second children type would default to one that requires `any`.
		return CodeLayerToastButtons<UndoToastActionMessage, typeof label, readonly []>(h, {
			action: { label, onClick: () => UndoToastActionMessage.ClickedUndo() },
			variant: 'default',
			toastId: h.props.toastId,
		})
	},
})

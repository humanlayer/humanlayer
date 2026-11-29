import { UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { Trash2 } from 'lucide'

export const DeleteArtifactConfirmDialogProps = Schema.Struct({
	open: Schema.Boolean,
	fileName: Schema.String,
})

export const DeleteArtifactConfirmDialogEvents = UiSchema.TaggedEnum({
	RequestedSilence: {},
	Confirmed: {},
	Cancelled: {},
	RequestedClose: {},
})

const DeleteArtifactConfirmDialogMessage = UiSchema.TaggedEnum({
	ToggledDontShow: { checked: Schema.Boolean },
	ClickedConfirm: {},
	ClickedCancel: {},
	RequestedCloseDeleteDialog: {},
})

// onSilencedChange(true) comes first, only when the box is checked, then onConfirm, then onOpenChange(false).
const confirmEvents = (dontShow: boolean) => {
	const closing = [DeleteArtifactConfirmDialogEvents.Confirmed(), DeleteArtifactConfirmDialogEvents.RequestedClose()]
	return dontShow ? [DeleteArtifactConfirmDialogEvents.RequestedSilence(), ...closing] : closing
}

export const DeleteArtifactConfirmDialog = Html.component({
	name: 'DeleteArtifactConfirmDialog',
	props: DeleteArtifactConfirmDialogProps,
	model: Schema.Struct({ dontShow: Schema.Boolean }),
	message: DeleteArtifactConfirmDialogMessage,
	events: DeleteArtifactConfirmDialogEvents,
}).make({
	init: () => ({ dontShow: false }),
	update: {
		ToggledDontShow: ($, { checked }) => $.evolve({ dontShow: checked }),
		ClickedConfirm: ($) => $.evolve({ dontShow: false }).emit(...confirmEvents($.model.dontShow)),
		ClickedCancel: ($) =>
			$.evolve({ dontShow: false }).emit(
				DeleteArtifactConfirmDialogEvents.Cancelled(),
				DeleteArtifactConfirmDialogEvents.RequestedClose(),
			),
		RequestedCloseDeleteDialog: ($) => $.emit(DeleteArtifactConfirmDialogEvents.RequestedClose()),
	},
	view: (h, model) =>
		Dialog(h, {
			props: { open: h.props.open },
			onEmit: {
				RequestedOpen: () => undefined,
				// onEscapeKeyDown and onPointerDownOutside preventDefault: only the close button and the footer buttons close it.
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' || reason === 'outside-press'
						? undefined
						: DeleteArtifactConfirmDialogMessage.RequestedCloseDeleteDialog(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, {
								class: 'flex items-center gap-2 text-destructive text-base font-bold',
							}).children(Icon(h, 'Trash2', Trash2, { class: 'h-4 w-4' }), 'Delete Artifact?'),
							DialogDescription(h, dialog).children(
								h.strong.children(h.props.fileName),
								' will be moved to trash. You can restore it later.',
							),
						),
						h.div.class('flex items-center gap-2 py-2').children(
							Checkbox(h, {
								key: 'dont-show-delete-again',
								id: 'dont-show-delete-again',
								checked: model.dontShow,
								onCheckedChange: (checked) =>
									DeleteArtifactConfirmDialogMessage.ToggledDontShow({ checked }),
							}),
							Label(h, { class: 'text-sm text-muted-foreground cursor-pointer' })
								.attr('for', 'dont-show-delete-again')
								.children("Don't ask me again"),
						),
						DialogFooter(h, { class: 'flex justify-end gap-2 sm:justify-end' }).children(
							Button(h, { variant: 'secondary' })
								.on('click', () => DeleteArtifactConfirmDialogMessage.ClickedCancel())
								.children('Cancel'),
							Button(h, { variant: 'destructive' })
								.on('click', () => DeleteArtifactConfirmDialogMessage.ClickedConfirm())
								.children(Icon(h, 'Trash2', Trash2, { class: 'h-3 w-3 mr-1' }), 'Delete'),
						),
					],
				}) ?? View.text(''),
		}),
})

import type { Html } from '@effect/ui/html'

import type { LauncherV3FormAttachment } from '@/modules/launcher-v3/launcher-v3-form'

import type { LauncherAttachmentChipsProps } from './launcher-attachment-types'
import { LauncherAttachmentChips } from './LauncherAttachmentChips.ui'

// The form's `ticket` and `attachments` values come in as input. Removing the ticket sets the field to null (`onClearTicket`), and removing a file sets the field to the list without it (`onChangeAttachments`). Returns null when there is nothing to show.
export const LauncherAttachmentChipsWired = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly ticket: LauncherAttachmentChipsProps['ticket']
		readonly attachments: readonly LauncherV3FormAttachment[]
		readonly uploadingFileNames: readonly string[]
		readonly disabled?: boolean | undefined
		readonly onClearTicket: Msg
		readonly onChangeAttachments: (attachments: readonly LauncherV3FormAttachment[]) => Msg
	},
) =>
	LauncherAttachmentChips(h, {
		ticket: input.ticket,
		attachments: input.attachments,
		uploadingFileNames: input.uploadingFileNames,
		disabled: input.disabled,
		onRemoveTicket: input.onClearTicket,
		onRemoveFile: (fileName) =>
			input.onChangeAttachments(input.attachments.filter((attachment) => attachment.fileName !== fileName)),
	})

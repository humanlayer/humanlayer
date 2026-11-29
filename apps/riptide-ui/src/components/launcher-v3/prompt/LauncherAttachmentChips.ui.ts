import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { File, Github, LoaderCircle, Ticket, X } from 'lucide'

import { TICKET_PROVIDER_LABELS, type LauncherAttachmentChipsProps } from './launcher-attachment-types'

const CHIP_CLASS = 'flex h-7 min-w-0 items-center gap-1.5 border bg-foreground/5 px-2 text-xs'

// Attached-file chips along the bottom of the composer: `onRemoveTicket` and `onRemoveFile` are the caller's messages. Returns null when there is nothing to show.
export const LauncherAttachmentChips = <Msg>(
	h: Html.H<Msg>,
	input: Pick<LauncherAttachmentChipsProps, 'ticket' | 'attachments' | 'uploadingFileNames' | 'disabled'> & {
		readonly onRemoveTicket: Msg
		readonly onRemoveFile: (fileName: string) => Msg
	},
) => {
	const { ticket, attachments, uploadingFileNames, disabled = false, onRemoveTicket, onRemoveFile } = input
	if (!ticket && attachments.length === 0 && uploadingFileNames.length === 0) {
		return null
	}
	return h.ul
		.attrs({ 'aria-label': 'Attached files', 'aria-live': 'polite' })
		.class('flex min-w-0 flex-wrap items-center gap-1.5')
		.children(
			ticket
				? h.li
						.key('ticket:chip')
						.class(CHIP_CLASS)
						.attr('title', `${TICKET_PROVIDER_LABELS[ticket.provider]} ticket ${ticket.ticketId}`)
						.children(
							ticket.provider === 'github'
								? Icon(h, 'Github', Github, { class: 'size-3.5 shrink-0' })
								: Icon(h, 'Ticket', Ticket, { class: 'size-3.5 shrink-0' }),
							h.span.class('min-w-0 max-w-64 truncate').children(ticket.name.trim() || ticket.ticketId),
							Button(h, { variant: 'ghost', size: 'icon', class: 'size-6 shrink-0' })
								.attr('aria-label', `Remove ${ticket.ticketId}`)
								.disabled(disabled)
								.on('click', onRemoveTicket)
								.children(Icon(h, 'X', X, { class: 'size-3' })),
						)
				: null,
			uploadingFileNames.map((fileName) =>
				h.li
					.key(`uploading:${fileName}`)
					.class(CHIP_CLASS)
					.attr('aria-label', `Uploading ${fileName}`)
					.children(
						Icon(h, 'File', File, { class: 'size-3.5 shrink-0 text-muted-foreground' }),
						h.span.class('min-w-0 max-w-40 truncate').attr('title', fileName).children(fileName),
						h.span
							.class('flex items-center gap-1 text-muted-foreground')
							.children(
								Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-3 animate-spin' }),
								' Uploading',
							),
					),
			),
			attachments.map((attachment) =>
				h.li
					.key(attachment.fileName)
					.class(CHIP_CLASS)
					.children(
						Icon(h, 'File', File, { class: 'size-3.5 shrink-0 text-muted-foreground' }),
						h.span
							.class('min-w-0 max-w-40 truncate')
							.attr('title', attachment.fileName)
							.children(attachment.fileName),
						Button(h, { variant: 'ghost', size: 'icon', class: 'size-6 shrink-0' })
							.attr('aria-label', `Remove ${attachment.fileName}`)
							.disabled(disabled)
							.on('click', onRemoveFile(attachment.fileName))
							.children(Icon(h, 'X', X, { class: 'size-3' })),
					),
			),
		)
}

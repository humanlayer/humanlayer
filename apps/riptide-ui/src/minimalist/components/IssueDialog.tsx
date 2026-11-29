import { Island } from '@humanlayer/ui/effect-ui/Island'

import { IssueDialog as IssueDialogPort, IssueDialogEvents } from '@/minimalist/components/IssueDialog.ui'
import type { Ticket, TicketProvider } from '@/minimalist/lib/tickets'

/** Asks for an issue ID or link and shows the issue's title before you attach it. */
export function IssueDialog({
	provider,
	projectRepository,
	onAttach,
	onClose,
}: {
	provider: TicketProvider
	/** `owner/name` of the project's repository, which GitHub lookups start in. */
	projectRepository: string | null
	onAttach: (ticket: Ticket) => void
	onClose: () => void
}) {
	return (
		<Island
			component={IssueDialogPort}
			props={{ provider, projectRepository }}
			onEmit={(event) =>
				IssueDialogEvents.match(event, {
					Attached: ({ ticket }) => {
						onAttach(ticket)
						onClose()
					},
					RequestedClose: () => onClose(),
				})
			}
		/>
	)
}

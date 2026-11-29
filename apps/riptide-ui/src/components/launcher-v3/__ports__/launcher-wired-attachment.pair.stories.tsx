import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { useForm } from 'react-hook-form'

import type { LauncherV3TicketAttachment } from '@/modules/launcher-v3/launcher-v3-form'

import { LauncherAttachmentControlWired } from '../prompt/LauncherAttachmentControlWired'
import { LauncherAttachmentControlWired as LauncherAttachmentControlWiredPort } from '../prompt/LauncherAttachmentControlWired.ui'

const meta = {
	title: 'Ports/LauncherWiredAttachment',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="flex w-[560px] max-w-full items-center gap-1 bg-foreground/5 p-2">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const LINEAR_TICKET: LauncherV3TicketAttachment = {
	provider: 'linear',
	ticketId: 'ENG-1234',
	name: '[ENG-1234] Fix session launch stalls',
	slug: 'eng-1234-fix-session-launch-stalls',
	url: null,
	githubRepository: null,
}

const noop = () => {}

function ReactAttachment({ ticket, disabled }: { ticket: LauncherV3TicketAttachment | null; disabled?: boolean }) {
	// SAFETY: a story: only the field this control reads is given.
	const form = useForm({ defaultValues: { ticket } as never })
	return <LauncherAttachmentControlWired control={form.control as never} onAddFiles={noop} disabled={disabled} />
}

// The React control writes the form on an attach; the port's parent does the same.
function PortAttachment({
	ticket: initialTicket,
	disabled,
}: {
	ticket: LauncherV3TicketAttachment | null
	disabled?: boolean
}) {
	const [ticket, setTicket] = useState(initialTicket)
	return (
		<Island
			component={LauncherAttachmentControlWiredPort}
			props={{ ticket, disabled }}
			onEmit={(event) => {
				if (event._tag === 'AttachedTicket') setTicket(event.ticket)
			}}
		/>
	)
}

export const ReactEmpty: Story = { render: () => <ReactAttachment ticket={null} /> }
export const PortEmpty: Story = { render: () => <PortAttachment ticket={null} /> }
export const ReactAttached: Story = { render: () => <ReactAttachment ticket={LINEAR_TICKET} /> }
export const PortAttached: Story = { render: () => <PortAttachment ticket={LINEAR_TICKET} /> }
export const ReactDisabled: Story = { render: () => <ReactAttachment ticket={null} disabled /> }
export const PortDisabled: Story = { render: () => <PortAttachment ticket={null} disabled /> }

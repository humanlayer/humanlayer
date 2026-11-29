import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { LauncherAttachmentChips } from '../prompt/LauncherAttachmentChips'
import type { LauncherAttachmentChipsProps } from '../prompt/launcher-attachment-types'
import { LauncherAttachmentChipsDemo } from './launcher-attachment-chips.pair.ui'

const meta = {
	title: 'Ports/LauncherAttachmentChips',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="flex w-[680px] max-w-full flex-wrap items-center gap-1 bg-foreground/5 p-2">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

type Chips = Pick<LauncherAttachmentChipsProps, 'ticket' | 'attachments' | 'uploadingFileNames' | 'disabled'>

const textAttachment = {
	fileName: 'repro-notes.md',
	contentType: 'text/markdown',
	fileSizeBytes: 412,
	contentHash: 'a'.repeat(64),
}
const imageAttachment = {
	fileName: 'screenshot.png',
	contentType: 'image/png',
	fileSizeBytes: 24_120,
	contentHash: 'b'.repeat(64),
}

const uploading: Chips = { ticket: null, attachments: [], uploadingFileNames: ['hashing.txt', 'screenshot.png'] }
const mixed: Chips = { ticket: null, attachments: [textAttachment], uploadingFileNames: ['screenshot.png'] }
const ticketOnly: Chips = {
	ticket: { provider: 'jira', ticketId: 'OPS-7', name: '' },
	attachments: [],
	uploadingFileNames: [],
}
const everything: Chips = {
	ticket: { provider: 'linear', ticketId: 'ENG-1234', name: '[ENG-1234] Fix session launch stalls' },
	attachments: [textAttachment, imageAttachment],
	uploadingFileNames: [],
}
const github: Chips = {
	ticket: { provider: 'github', ticketId: '42', name: '[acme/app#42] Crash on launch' },
	attachments: [],
	uploadingFileNames: [],
}
const longName: Chips = {
	ticket: null,
	attachments: [{ ...textAttachment, fileName: 'a-very-long-file-name-that-truncates-in-the-completed-attachment-chip.md' }],
	uploadingFileNames: [],
}
const disabled: Chips = { ticket: null, attachments: [textAttachment], uploadingFileNames: [], disabled: true }

const noop = () => {}
const react = (chips: Chips) => () => <LauncherAttachmentChips {...chips} onRemoveTicket={noop} onRemoveFile={noop} />
const port = (chips: Chips) => () => <Island component={LauncherAttachmentChipsDemo} props={{ chips }} />

export const ReactUploading: Story = { render: react(uploading) }
export const PortUploading: Story = { render: port(uploading) }
export const ReactMixed: Story = { render: react(mixed) }
export const PortMixed: Story = { render: port(mixed) }
export const ReactTicketOnly: Story = { render: react(ticketOnly) }
export const PortTicketOnly: Story = { render: port(ticketOnly) }
export const ReactEverything: Story = { render: react(everything) }
export const PortEverything: Story = { render: port(everything) }
export const ReactGithub: Story = { render: react(github) }
export const PortGithub: Story = { render: port(github) }
export const ReactLongName: Story = { render: react(longName) }
export const PortLongName: Story = { render: port(longName) }
export const ReactDisabled: Story = { render: react(disabled) }
export const PortDisabled: Story = { render: port(disabled) }

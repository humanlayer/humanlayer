import type { Meta, StoryObj } from '@storybook/react-vite'
import { fn } from 'storybook/test'

import { CreateOrganizationLink } from '../CreateOrganizationLink'
import { DomainInputRow } from '../DomainInputRow'
import { InvitationListItem } from '../InvitationListItem'
import { OrganizationListItem } from '../OrganizationListItem'
import { CreateOrganizationLink as ReactCreateOrganizationLink } from './CreateOrganizationLink.original'
import { DomainInputRow as ReactDomainInputRow } from './DomainInputRow.original'
import { InvitationListItem as ReactInvitationListItem } from './InvitationListItem.original'
import { OrganizationListItem as ReactOrganizationListItem } from './OrganizationListItem.original'

// `React*` stories draw the original components (kept beside as `*.original.tsx`); `Port*` draw the Island adapters.
const meta = {
	title: 'Ports/Organizations',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="flex w-96 flex-col gap-2">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const organization = { organizationId: 'org-1', organizationName: 'Acme Corp', role: 'admin' }
const invitation = { id: 'inv-1', token: 'tok-1', organization: { name: 'Globex', domains: ['example.com'] } }
const orphanInvitation = { id: 'inv-2', token: 'tok-2', organization: null }

export const ReactLink: Story = { render: () => <ReactCreateOrganizationLink className="w-full" /> }
export const PortLink: Story = { render: () => <CreateOrganizationLink className="w-full" /> }
export const ReactLinkCompact: Story = { render: () => <ReactCreateOrganizationLink compact /> }
export const PortLinkCompact: Story = { render: () => <CreateOrganizationLink compact /> }
export const ReactLinkDisabled: Story = { render: () => <ReactCreateOrganizationLink disabled className="w-full" /> }
export const PortLinkDisabled: Story = { render: () => <CreateOrganizationLink disabled className="w-full" /> }

export const ReactDomain: Story = {
	render: () => <ReactDomainInputRow value="example.com" onChange={fn()} onRemove={fn()} />,
}
export const PortDomain: Story = {
	render: () => <DomainInputRow value="example.com" onChange={fn()} onRemove={fn()} />,
}
export const ReactDomainInvalid: Story = {
	render: () => <ReactDomainInputRow value="not a domain" onChange={fn()} onRemove={fn()} error="Invalid" />,
}
export const PortDomainInvalid: Story = {
	render: () => <DomainInputRow value="not a domain" onChange={fn()} onRemove={fn()} error="Invalid" />,
}
export const ReactDomainDisabled: Story = {
	render: () => <ReactDomainInputRow value="" onChange={fn()} onRemove={fn()} disabled />,
}
export const PortDomainDisabled: Story = {
	render: () => <DomainInputRow value="" onChange={fn()} onRemove={fn()} disabled />,
}

export const ReactInvitation: Story = {
	render: () => <ReactInvitationListItem invitation={invitation} onAccept={fn()} />,
}
export const PortInvitation: Story = { render: () => <InvitationListItem invitation={invitation} onAccept={fn()} /> }
export const ReactInvitationAccepting: Story = {
	render: () => <ReactInvitationListItem invitation={orphanInvitation} onAccept={fn()} isAccepting />,
}
export const PortInvitationAccepting: Story = {
	render: () => <InvitationListItem invitation={orphanInvitation} onAccept={fn()} isAccepting />,
}
export const ReactInvitationDisabled: Story = {
	render: () => <ReactInvitationListItem invitation={invitation} onAccept={fn()} disabled />,
}
export const PortInvitationDisabled: Story = {
	render: () => <InvitationListItem invitation={invitation} onAccept={fn()} disabled />,
}

export const ReactOrganization: Story = {
	render: () => <ReactOrganizationListItem organization={organization} domains={['example.com']} onSelect={fn()} />,
}
export const PortOrganization: Story = {
	render: () => <OrganizationListItem organization={organization} domains={['example.com']} onSelect={fn()} />,
}
export const ReactOrganizationNoLogo: Story = {
	render: () => <ReactOrganizationListItem organization={{ ...organization, role: undefined }} onSelect={fn()} />,
}
export const PortOrganizationNoLogo: Story = {
	render: () => <OrganizationListItem organization={{ ...organization, role: undefined }} onSelect={fn()} />,
}
export const ReactOrganizationLoading: Story = {
	render: () => <ReactOrganizationListItem organization={organization} onSelect={fn()} isLoading />,
}
export const PortOrganizationLoading: Story = {
	render: () => <OrganizationListItem organization={organization} onSelect={fn()} isLoading />,
}
export const ReactOrganizationDisabled: Story = {
	render: () => <ReactOrganizationListItem organization={organization} onSelect={fn()} disabled />,
}
export const PortOrganizationDisabled: Story = {
	render: () => <OrganizationListItem organization={organization} onSelect={fn()} disabled />,
}

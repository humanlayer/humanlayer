import type { Meta, StoryObj } from '@storybook/react'

import { ArtifactSharingDialog } from '../ArtifactSharingDialog'
import { ReactArtifactSharingDialog } from './ReactArtifactSharingDialog.reference'

const meta = { title: 'Ports/ArtifactSharing', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const base = {
	open: true,
	fileName: 'design-notes.md',
	organizationName: 'Acme',
	permission: 'view',
	canEditPermission: true,
	publicSharingEnabled: true,
	isPending: false,
	canCopy: true,
	onOpenChange: noop,
	onPermissionChange: noop,
	onCopyLink: noop,
} as const

export const ReactOpen: Story = { render: () => <ReactArtifactSharingDialog {...base} /> }
export const PortOpen: Story = { render: () => <ArtifactSharingDialog {...base} /> }

export const ReactOff: Story = {
	render: () => <ReactArtifactSharingDialog {...base} permission="off" publicSharingEnabled={false} canCopy={false} />,
}
export const PortOff: Story = {
	render: () => <ArtifactSharingDialog {...base} permission="off" publicSharingEnabled={false} canCopy={false} />,
}

export const ReactComment: Story = {
	render: () => <ReactArtifactSharingDialog {...base} permission="comment" isPending />,
}
export const PortComment: Story = {
	render: () => <ArtifactSharingDialog {...base} permission="comment" isPending />,
}

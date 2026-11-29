import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { ResourceNotFound } from '../ResourceNotFound.ui'
import { ReactResourceNotFound } from './ReactResourceNotFound.reference'

const meta = {
	title: 'Ports/ResourceNotFound',
	parameters: { layout: 'fullscreen' },
	decorators: [
		(Story) => (
			<div className="h-[420px] w-[640px]">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const backTo = { label: 'Back to sessions', path: '/sessions' }
const backToHome = { label: 'Back to home', path: '/' }

export const ReactPlain: Story = { render: () => <ReactResourceNotFound showOrganizationSwitcher={false} /> }
export const PortPlain: Story = {
	render: () => <Island component={ResourceNotFound} props={{ showOrganizationSwitcher: false }} />,
}

export const ReactBackTo: Story = {
	render: () => (
		<ReactResourceNotFound
			showOrganizationSwitcher={false}
			title="Session not found"
			description="It may have been deleted, or it may belong to a different organization."
			backTo={backTo}
		/>
	),
}
export const PortBackTo: Story = {
	render: () => (
		<Island
			component={ResourceNotFound}
			props={{
				showOrganizationSwitcher: false,
				title: 'Session not found',
				description: 'It may have been deleted, or it may belong to a different organization.',
				backTo,
			}}
		/>
	),
}

// The preview's router sits at `/`, so this link is the active one.
export const ReactBackToActive: Story = {
	render: () => <ReactResourceNotFound showOrganizationSwitcher={false} backTo={backToHome} />,
}
export const PortBackToActive: Story = {
	render: () => (
		<Island component={ResourceNotFound} props={{ showOrganizationSwitcher: false, backTo: backToHome }} />
	),
}

export const ReactWithSwitcher: Story = { render: () => <ReactResourceNotFound backTo={backTo} /> }
export const PortWithSwitcher: Story = {
	render: () => <Island component={ResourceNotFound} props={{ backTo }} />,
}

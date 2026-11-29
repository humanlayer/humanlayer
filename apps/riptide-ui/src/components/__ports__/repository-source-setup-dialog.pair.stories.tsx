import { Dialog, DialogContent } from '@humanlayer/ui/components/dialog'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'

import { RepositorySourceRecoveryDialog, RepositorySourceSetupForm } from '../RepositorySourceSetupDialog'
import { RepositorySourceSetupDemo, SETUP_REPOSITORIES, SETUP_SOURCES } from './repository-source-setup-dialog.pair.ui'

const meta = { title: 'Ports/RepositorySourceSetupDialog', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const noopAsync = async () => {}

function ReactSetup({ pending, allowUnknown }: { pending: boolean; allowUnknown: boolean }) {
	return (
		<Dialog open>
			<DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-2xl">
				<RepositorySourceSetupForm
					project={{ repositories: SETUP_REPOSITORIES }}
					hostName="work-laptop"
					initialSources={SETUP_SOURCES}
					isColocated={false}
					allowUnknown={allowUnknown}
					pending={pending}
					submitLabel={allowUnknown ? 'Save' : 'Save & launch'}
					onCancel={noop}
					onSave={noopAsync}
				/>
			</DialogContent>
		</Dialog>
	)
}

export const ReactRecovery: Story = {
	render: () => (
		<RepositorySourceRecoveryDialog
			repository={{
				repositoryIdentity: 'github.com/humanlayer/humanlayer',
				default: true,
				sourcePath: '~/code/humanlayer',
			}}
			hostName="work-laptop"
			isColocated={false}
			pending={false}
			onCancel={noop}
			onSave={noopAsync}
		/>
	),
}
export const PortRecovery: Story = { render: () => <Island component={RepositorySourceSetupDemo} props={{ kind: 'recovery' }} /> }
export const ReactSetupLaunch: Story = { render: () => <ReactSetup pending={false} allowUnknown={false} /> }
export const PortSetupLaunch: Story = { render: () => <Island component={RepositorySourceSetupDemo} props={{ kind: 'setup' }} /> }
export const ReactSetupPending: Story = { render: () => <ReactSetup pending allowUnknown={false} /> }
export const PortSetupPending: Story = {
	render: () => <Island component={RepositorySourceSetupDemo} props={{ kind: 'setupPending' }} />,
}
export const ReactSetupSettings: Story = { render: () => <ReactSetup pending={false} allowUnknown /> }
export const PortSetupSettings: Story = {
	render: () => <Island component={RepositorySourceSetupDemo} props={{ kind: 'setupSettings' }} />,
}

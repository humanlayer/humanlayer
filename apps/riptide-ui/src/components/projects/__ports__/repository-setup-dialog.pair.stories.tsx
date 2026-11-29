import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { RepositorySetupDialog } from '../RepositorySetupDialog'
import {
	PAIR_DIALOG_IDENTITY,
	pairDialogOnSaved,
	pairDialogProject,
	RepositorySetupDialogPairDemo,
} from './repository-setup-dialog.pair.ui'

const meta = { title: 'Ports/RepositorySetupDialog', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactOpen: Story = {
	render: () => (
		<RepositorySetupDialog
			project={pairDialogProject}
			identity={PAIR_DIALOG_IDENTITY}
			onClose={() => {}}
			onSaved={pairDialogOnSaved}
		/>
	),
}

export const PortOpen: Story = { render: () => <Island component={RepositorySetupDialogPairDemo} props={{}} /> }

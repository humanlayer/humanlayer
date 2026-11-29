import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { AddRepositoriesDialog } from '../AddRepositoriesDialog'
import { AddRepositoriesDialog as AddRepositoriesDialogUi } from '../AddRepositoriesDialog.ui'
import { ProjectEditDialog } from '../ProjectEditDialog'
import { ProjectEditDialog as ProjectEditDialogUi } from '../ProjectEditDialog.ui'

const meta = { title: 'Ports/ProjectDialogs', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

type Project = RiptideApiOutputs['projects']['v2']['list']['projects'][number]

// SAFETY: a story fixture holding the fields the dialogs read; the other fields of a listed project are never touched.
const project = {
	id: 'project-1',
	name: 'Web app',
	description: 'The customer-facing web application',
	private: false,
	resourceOwnerUserId: 'user-1',
	repositories: [],
} as unknown as Project

const privateProject = { ...project, name: 'Internal tools', description: null, private: true } as Project

const noop = () => {}
const refresh = async () => {}

export const ReactEdit: Story = {
	render: () => <ProjectEditDialog project={project} onClose={noop} onSaved={refresh} />,
}
export const PortEdit: Story = {
	render: () => <Island component={ProjectEditDialogUi} props={{ project, onSaved: refresh }} onEmit={noop} />,
}
export const ReactEditPrivate: Story = {
	render: () => <ProjectEditDialog project={privateProject} onClose={noop} onSaved={refresh} />,
}
export const PortEditPrivate: Story = {
	render: () => (
		<Island component={ProjectEditDialogUi} props={{ project: privateProject, onSaved: refresh }} onEmit={noop} />
	),
}

// Storybook is not the desktop app, so the dialog shows its browser branch.
export const ReactAddBrowser: Story = {
	render: () => <AddRepositoriesDialog project={project} onClose={noop} onChanged={refresh} />,
}
export const PortAddBrowser: Story = {
	render: () => (
		<Island component={AddRepositoriesDialogUi} props={{ project, onChanged: refresh }} onEmit={noop} />
	),
}

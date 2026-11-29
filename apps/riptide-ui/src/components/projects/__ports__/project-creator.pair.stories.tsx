import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { ProjectCreator } from '../ProjectCreator'
import { ProjectCreator as ProjectCreatorUi } from '../ProjectCreator.ui'
import { ProjectLocationEditor, ProjectLocationEditorForm } from '../ProjectLocationEditor'
import { ProjectLocationEditor as ProjectLocationEditorUi } from '../ProjectLocationEditor.ui'
import { ProjectLocationEditorFormPairDemo } from './project-creator.pair.ui'

const meta = {
	title: 'Ports/ProjectCreator',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[640px] pb-96">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

type Project = RiptideApiOutputs['projects']['v2']['list']['projects'][number]

const noop = () => {}
const create = async () => {}
const refresh = async () => {}

const githubRepositories = [
	{
		connectionId: 'c1',
		repositoryId: '1',
		fullName: 'acme/web',
		accountLogin: 'acme',
		private: true,
		archived: false,
		defaultBranch: 'main',
	},
]

export const ReactEmpty: Story = {
	render: () => <ProjectCreator onCreate={create} pending={false} githubRepositories={githubRepositories} />,
}
export const PortEmpty: Story = {
	render: () => (
		<Island
			component={ProjectCreatorUi}
			props={{ onCreate: create, hasCancel: false, pending: false, githubRepositories }}
			onEmit={noop}
		/>
	),
}

export const ReactCancelPending: Story = {
	render: () => <ProjectCreator onCreate={create} onCancel={noop} pending githubRepositories={githubRepositories} />,
}
export const PortCancelPending: Story = {
	render: () => (
		<Island
			component={ProjectCreatorUi}
			props={{ onCreate: create, hasCancel: true, pending: true, githubRepositories }}
			onEmit={noop}
		/>
	),
}

// SAFETY: a story fixture holding the fields the form reads; the other fields of a listed project are never touched.
const project = {
	id: 'project-1',
	name: 'Web app',
	repositories: [{ repositoryIdentity: 'github.com/acme/web' }, { repositoryIdentity: 'github.com/acme/docs' }],
} as unknown as Project

// Storybook is not the desktop app, so the dialog shows the no-host message.
export const ReactLocationNoHost: Story = {
	render: () => <ProjectLocationEditor project={project} onClose={noop} onSaved={refresh} />,
}
export const PortLocationNoHost: Story = {
	render: () => <Island component={ProjectLocationEditorUi} props={{ project, onSaved: refresh }} onEmit={noop} />,
}

export const ReactLocationForm: Story = {
	render: () => (
		<ProjectLocationEditorForm
			project={project}
			initialPaths={{ 'github.com/acme/docs': '/Users/me/docs' }}
			onClose={noop}
			onSaved={refresh}
			onSave={create}
			pending={false}
			discoverRepositories={async () => []}
		/>
	),
}
export const PortLocationForm: Story = {
	render: () => <Island component={ProjectLocationEditorFormPairDemo} props={{}} />,
}

import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useForm } from 'react-hook-form'

import { ProjectRepositoryEditor } from '../ProjectRepositoryEditor'
import type { ProjectCreatorFormValues } from '../ProjectCreator'
import {
	multipleRemotes,
	pairErrors,
	ProjectRepositoryEditorPairDemo,
	type ProjectRepositoryEditorPairVariant,
	repositoryValues,
} from './project-repository-editor.pair.ui'

const meta = {
	title: 'Ports/ProjectRepositoryEditor',
	parameters: { layout: 'padded' },
	decorators: [
		(Story) => (
			<div className="w-[640px] pb-40">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

type Repository = ProjectCreatorFormValues['repositories'][number]

const ReactEditor = ({
	repository = repositoryValues,
	roomy,
	disabled = false,
	removable = false,
	withErrors = false,
}: {
	repository?: Repository
	roomy?: boolean
	disabled?: boolean
	removable?: boolean
	withErrors?: boolean
}) => {
	const form = useForm<ProjectCreatorFormValues>({
		shouldFocusError: false,
		defaultValues: { name: 'Demo', visibleToOrganization: true, repositories: [repository] },
		errors: withErrors
			? {
					repositories: [
						{
							remoteUrl: { type: 'custom', message: pairErrors.remoteUrl },
							defaultBranch: { type: 'custom', message: pairErrors.defaultBranch },
						},
					],
				}
			: undefined,
	})
	return (
		<ProjectRepositoryEditor
			control={form.control}
			index={0}
			onDefault={() => {}}
			onRemove={removable ? () => {} : undefined}
			disabled={disabled}
			roomy={roomy}
		/>
	)
}

const portOf = (variant: typeof ProjectRepositoryEditorPairVariant.Type): Story => ({
	render: () => <Island component={ProjectRepositoryEditorPairDemo} props={{ variant }} />,
})

export const ReactSingle: Story = { render: () => <ReactEditor /> }
export const PortSingle: Story = portOf('single')

export const ReactDefaultRemovable: Story = {
	render: () => <ReactEditor repository={{ ...repositoryValues, default: true }} removable />,
}
export const PortDefaultRemovable: Story = portOf('default-removable')

export const ReactMultipleRemotes: Story = {
	render: () => <ReactEditor repository={{ ...repositoryValues, remotes: multipleRemotes }} />,
}
export const PortMultipleRemotes: Story = portOf('multiple-remotes')

export const ReactRoomy: Story = { render: () => <ReactEditor roomy /> }
export const PortRoomy: Story = portOf('roomy')

export const ReactErrors: Story = { render: () => <ReactEditor withErrors /> }
export const PortErrors: Story = portOf('errors')

export const ReactDisabled: Story = { render: () => <ReactEditor disabled removable /> }
export const PortDisabled: Story = portOf('disabled')

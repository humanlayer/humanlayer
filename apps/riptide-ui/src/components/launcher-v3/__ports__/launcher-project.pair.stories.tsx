import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { useForm } from 'react-hook-form'

import { LauncherProjectDrawerWired as LauncherProjectDrawerWiredReact } from '../controls/useLauncherV3Project'
import {
	LauncherProjectDrawerWired,
	type LauncherV3Project,
	resolveLauncherV3Project,
} from '../controls/useLauncherV3Project.ui'

const meta = {
	title: 'Ports/LauncherProject',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[640px] max-w-full p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const repository = (name: string, isDefault: boolean) => ({
	repositoryIdentity: `github.com/humanlayer/${name}`,
	description: name === 'syncopate' ? 'The web app' : undefined,
	default: isDefault,
})

const recipeOf = (repositories: ReturnType<typeof repository>[]) => ({
	id: 'project-1',
	name: 'Syncopate platform',
	archived: false,
	repositories,
})

const projectOf = (
	data: { project: ReturnType<typeof recipeOf>; location: { repositoryPaths: Record<string, string> } } | undefined,
	options: { enabled?: boolean; error?: Error | null } = {},
): LauncherV3Project =>
	resolveLauncherV3Project({
		projectId: 'project-1',
		hostId: 'host-1',
		slug: 'fix-retry',
		defaultRepositoryIdentity: null,
		enabled: options.enabled ?? true,
		// SAFETY: a story: the recipe has the fields the drawer reads.
		project: { data: data as never, error: options.error ?? null },
		sources: undefined,
	})

const several = recipeOf([repository('syncopate', true), repository('agentlayer', false), repository('cli', false)])
const paths = {
	'github.com/humanlayer/syncopate': '/work/syncopate',
	'github.com/humanlayer/agentlayer': '/work/agentlayer',
}

const ready = projectOf({ project: several, location: { repositoryPaths: paths } })
const single = projectOf({ project: recipeOf([repository('syncopate', true)]), location: { repositoryPaths: {} } })
const noDefault = projectOf({
	project: recipeOf([repository('syncopate', false), repository('agentlayer', false)]),
	location: { repositoryPaths: {} },
})
const loading = projectOf(undefined)
const disabledFlag = projectOf(undefined, { enabled: false })
const failed = projectOf(undefined, { error: new Error('Project not found.') })

function ReactDrawer({ project, disabled }: { project: LauncherV3Project; disabled?: boolean }) {
	const form = useForm({
		// SAFETY: a story: only the field this control writes is given.
		defaultValues: { projectDefaultRepositoryIdentity: null } as never,
	})
	return <LauncherProjectDrawerWiredReact control={form.control as never} project={project} disabled={disabled} />
}

// The adapter's job: hold the form value and write the picked repository back into it.
function PortDrawer({ project, disabled }: { project: LauncherV3Project; disabled?: boolean }) {
	const [defaultRepository, setDefaultRepository] = useState<string | null>(null)
	return (
		<Island
			component={LauncherProjectDrawerWired}
			props={{ project, defaultRepository, disabled }}
			onEmit={(event) => setDefaultRepository(event.repositoryIdentity)}
		/>
	)
}

export const ReactReady: Story = { render: () => <ReactDrawer project={ready} /> }
export const PortReady: Story = { render: () => <PortDrawer project={ready} /> }

export const ReactDisabled: Story = { render: () => <ReactDrawer project={ready} disabled /> }
export const PortDisabled: Story = { render: () => <PortDrawer project={ready} disabled /> }

export const ReactSingle: Story = { render: () => <ReactDrawer project={single} /> }
export const PortSingle: Story = { render: () => <PortDrawer project={single} /> }

export const ReactNoDefault: Story = { render: () => <ReactDrawer project={noDefault} /> }
export const PortNoDefault: Story = { render: () => <PortDrawer project={noDefault} /> }

export const ReactLoading: Story = { render: () => <ReactDrawer project={loading} /> }
export const PortLoading: Story = { render: () => <PortDrawer project={loading} /> }

export const ReactFlagOff: Story = { render: () => <ReactDrawer project={disabledFlag} /> }
export const PortFlagOff: Story = { render: () => <PortDrawer project={disabledFlag} /> }

export const ReactFailed: Story = { render: () => <ReactDrawer project={failed} /> }
export const PortFailed: Story = { render: () => <PortDrawer project={failed} /> }

import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useForm } from 'react-hook-form'

import { resolveWorkspaceReadState } from '@/modules/launcher-v3/launcher-v3-workspace'

import {
	LauncherWorkspaceDrawerWired as LauncherWorkspaceDrawerWiredReact,
	LauncherWorktreeTimingControl as LauncherWorktreeTimingControlReact,
} from '../controls/LauncherWorktreeTimingControlWired'
import {
	LauncherWorkspaceDrawerWired,
	LauncherWorktreeTimingControl,
	type LauncherV3Workspace,
} from '../controls/LauncherWorktreeTimingControlWired.ui'

const meta = {
	title: 'Ports/LauncherWorkspace',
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

const noop = () => {}

const reposOf = (count: number) =>
	Array.from({ length: count }, (_, index) =>
		index === 0
			? { localPath: '.', description: 'The web app' }
			: { localPath: `../service-${index}`, description: `Service number ${index}` },
	)

const workspaceOf = (overrides: Partial<LauncherV3Workspace> = {}, repoCount = 3): LauncherV3Workspace => ({
	directory: '/work/app',
	hostId: 'host-1',
	isColocated: true,
	isInsideGitRepository: true,
	timing: 'now',
	readState: resolveWorkspaceReadState({
		directory: '/work/app',
		repoContent: JSON.stringify({ repos: reposOf(repoCount) }),
		localContent: null,
	}),
	selection: { excludedLocalPaths: new Set(['../service-2']), defaultLaunchRepositoryLocalPath: '.' },
	projection: { kind: 'not-now' },
	projectForTaskSlug: () => ({ kind: 'not-now' }),
	...overrides,
})

function ReactDrawer({ workspace }: { workspace: LauncherV3Workspace }) {
	const form = useForm({
		// SAFETY: a story: only the two fields this control writes are given.
		defaultValues: { excludedRepositoryLocalPaths: [], defaultLaunchRepositoryLocalPath: '.' } as never,
	})
	return <LauncherWorkspaceDrawerWiredReact control={form.control as never} workspace={workspace} />
}

const PortDrawer = ({ workspace }: { workspace: LauncherV3Workspace }) => (
	<Island component={LauncherWorkspaceDrawerWired} props={{ workspace, defaultRepository: '.' }} />
)

const multi = workspaceOf()
const many = workspaceOf({}, 7)
const blocked = workspaceOf({
	projection: { kind: 'blocked', reason: { code: 'no-default-repository', message: 'Choose a default repository.' } },
})
const single = workspaceOf({
	readState: resolveWorkspaceReadState({ directory: '/work/app', repoContent: null, localContent: null }),
})
const loading = workspaceOf({ readState: { status: 'loading' } })
const invalid = workspaceOf({
	readState: { status: 'error', file: 'workspace.json', message: 'Unexpected token.' },
})
const inPlace = workspaceOf({ projection: { kind: 'in-place', directory: '/work/app' } })

export const ReactTimingNow: Story = {
	render: () => (
		<LauncherWorktreeTimingControlReact value="now" repositoryCount={1} onChange={noop} onBlur={noop} />
	),
}
export const PortTimingNow: Story = {
	render: () => <Island component={LauncherWorktreeTimingControl} props={{ value: 'now', repositoryCount: 1 }} />,
}
export const ReactTimingLaterMany: Story = {
	render: () => (
		<LauncherWorktreeTimingControlReact value="later" repositoryCount={3} onChange={noop} onBlur={noop} />
	),
}
export const PortTimingLaterMany: Story = {
	render: () => <Island component={LauncherWorktreeTimingControl} props={{ value: 'later', repositoryCount: 3 }} />,
}
export const ReactTimingBlocked: Story = {
	render: () => (
		<LauncherWorktreeTimingControlReact value="now" repositoryCount={2} blocked onChange={noop} onBlur={noop} />
	),
}
export const PortTimingBlocked: Story = {
	render: () => (
		<Island component={LauncherWorktreeTimingControl} props={{ value: 'now', repositoryCount: 2, blocked: true }} />
	),
}
export const ReactTimingDisabled: Story = {
	render: () => (
		<LauncherWorktreeTimingControlReact value="never" repositoryCount={1} disabled onChange={noop} onBlur={noop} />
	),
}
export const PortTimingDisabled: Story = {
	render: () => (
		<Island component={LauncherWorktreeTimingControl} props={{ value: 'never', repositoryCount: 1, disabled: true }} />
	),
}
export const ReactTimingNoWorktrees: Story = {
	render: () => (
		<LauncherWorktreeTimingControlReact
			value="never"
			repositoryCount={1}
			worktreeOptionsDisabled
			onChange={noop}
			onBlur={noop}
		/>
	),
}
export const PortTimingNoWorktrees: Story = {
	render: () => (
		<Island
			component={LauncherWorktreeTimingControl}
			props={{ value: 'never', repositoryCount: 1, worktreeOptionsDisabled: true }}
		/>
	),
}

export const ReactDrawerMulti: Story = { render: () => <ReactDrawer workspace={multi} /> }
export const PortDrawerMulti: Story = { render: () => <PortDrawer workspace={multi} /> }
export const ReactDrawerMany: Story = { render: () => <ReactDrawer workspace={many} /> }
export const PortDrawerMany: Story = { render: () => <PortDrawer workspace={many} /> }
export const ReactDrawerBlocked: Story = { render: () => <ReactDrawer workspace={blocked} /> }
export const PortDrawerBlocked: Story = { render: () => <PortDrawer workspace={blocked} /> }
export const ReactDrawerSingle: Story = { render: () => <ReactDrawer workspace={single} /> }
export const PortDrawerSingle: Story = { render: () => <PortDrawer workspace={single} /> }
export const ReactDrawerLoading: Story = { render: () => <ReactDrawer workspace={loading} /> }
export const PortDrawerLoading: Story = { render: () => <PortDrawer workspace={loading} /> }
export const ReactDrawerInvalid: Story = { render: () => <ReactDrawer workspace={invalid} /> }
export const PortDrawerInvalid: Story = { render: () => <PortDrawer workspace={invalid} /> }
export const ReactDrawerInPlace: Story = { render: () => <ReactDrawer workspace={inPlace} /> }
export const PortDrawerInPlace: Story = { render: () => <PortDrawer workspace={inPlace} /> }

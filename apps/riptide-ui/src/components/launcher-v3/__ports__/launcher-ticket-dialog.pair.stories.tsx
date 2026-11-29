import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker'

import { LauncherTicketDialog } from '../prompt/LauncherTicketDialog'
import { LauncherTicketDialog as LauncherTicketDialogPort } from '../prompt/LauncherTicketDialog.ui'

const meta = {
	title: 'Ports/LauncherTicketDialog',
	parameters: { layout: 'fullscreen' },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const githubRepositories: GitHubRepositoryOption[] = [
	{
		connectionId: '11111111-1111-4111-8111-111111111111',
		repositoryId: '77',
		fullName: 'acme/web',
		accountLogin: 'acme',
		private: false,
		archived: false,
	},
	{
		connectionId: '11111111-1111-4111-8111-111111111111',
		repositoryId: '78',
		fullName: 'acme/api',
		accountLogin: 'acme',
		private: true,
		archived: false,
	},
]

const base = {
	provider: 'linear',
	input: '',
	loading: false,
	error: null,
	resolvedName: null,
	githubRepositories: [],
	selectedGitHubRepositoryId: null,
} as const

const resolved = { ...base, input: 'ENG-1234', resolvedName: '[ENG-1234] Fix session launch stalls' } as const
const lookupError = {
	...base,
	input: 'ENG-9999',
	error: "Couldn't load Linear ticket ENG-9999. It may not exist, or the integration may not have access.",
} as const
const github = {
	...base,
	provider: 'github',
	input: '42',
	resolvedName: '[acme/web#42] Fix flaky preview',
	githubRepositories,
	selectedGitHubRepositoryId: '77',
} as const

export const ReactEmpty: Story = {
	render: () => (
		<LauncherTicketDialog
			{...base}
			onInputChange={noop}
			onSelectGitHubRepository={noop}
			onAttach={noop}
			onClose={noop}
		/>
	),
}
export const PortEmpty: Story = { render: () => <Island component={LauncherTicketDialogPort} props={base} /> }

export const ReactResolved: Story = {
	render: () => (
		<LauncherTicketDialog
			{...resolved}
			onInputChange={noop}
			onSelectGitHubRepository={noop}
			onAttach={noop}
			onClose={noop}
		/>
	),
}
export const PortResolved: Story = { render: () => <Island component={LauncherTicketDialogPort} props={resolved} /> }

export const ReactLoading: Story = {
	render: () => (
		<LauncherTicketDialog
			{...base}
			input="ENG-1234"
			loading
			onInputChange={noop}
			onSelectGitHubRepository={noop}
			onAttach={noop}
			onClose={noop}
		/>
	),
}
export const PortLoading: Story = {
	render: () => <Island component={LauncherTicketDialogPort} props={{ ...base, input: 'ENG-1234', loading: true }} />,
}

export const ReactLookupError: Story = {
	render: () => (
		<LauncherTicketDialog
			{...lookupError}
			onInputChange={noop}
			onSelectGitHubRepository={noop}
			onAttach={noop}
			onClose={noop}
		/>
	),
}
export const PortLookupError: Story = {
	render: () => <Island component={LauncherTicketDialogPort} props={lookupError} />,
}

export const ReactGitHub: Story = {
	render: () => (
		<LauncherTicketDialog
			{...github}
			onInputChange={noop}
			onSelectGitHubRepository={noop}
			onAttach={noop}
			onClose={noop}
		/>
	),
}
export const PortGitHub: Story = { render: () => <Island component={LauncherTicketDialogPort} props={github} /> }

export const ReactDisabled: Story = {
	render: () => (
		<LauncherTicketDialog
			{...resolved}
			disabled
			onInputChange={noop}
			onSelectGitHubRepository={noop}
			onAttach={noop}
			onClose={noop}
		/>
	),
}
export const PortDisabled: Story = {
	render: () => <Island component={LauncherTicketDialogPort} props={{ ...resolved, disabled: true }} />,
}

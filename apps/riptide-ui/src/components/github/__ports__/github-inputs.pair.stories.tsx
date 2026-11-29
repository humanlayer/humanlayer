import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { GitHubIssueInput } from '../../GitHubIssueInput'
import { GitHubRepositoryPicker } from '../../GitHubRepositoryPicker'
import { GitHubIssueInputDemo, GitHubRepositoryPickerDemo } from './github-inputs.pair.ui'

const noop = () => {}

const repositories = [
	{
		connectionId: 'connection-acme',
		repositoryId: '101',
		fullName: 'acme/web-platform',
		accountLogin: 'acme',
		private: true,
		archived: false,
	},
	{
		connectionId: 'connection-acme',
		repositoryId: '102',
		fullName: 'acme/design-system',
		accountLogin: 'acme',
		private: false,
		archived: false,
	},
	{
		connectionId: 'connection-personal',
		repositoryId: '103',
		fullName: 'octocat/retired-prototype',
		accountLogin: 'octocat',
		private: true,
		archived: true,
	},
] as const

const meta = {
	title: 'Ports/GitHubInputs',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[min(34rem,calc(100vw-2rem))]">
				<Story />
			</div>
		),
	],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const URL = 'https://github.com/acme/web-platform/issues/482'
const MISMATCH = 'The issue URL does not match the selected repository.'

export const ReactIssueNumber: Story = { render: () => <GitHubIssueInput value="482" onChange={noop} /> }
export const PortIssueNumber: Story = {
	render: () => <Island component={GitHubIssueInputDemo} props={{ value: '482' }} />,
}

export const ReactIssueFullUrl: Story = { render: () => <GitHubIssueInput value={URL} onChange={noop} /> }
export const PortIssueFullUrl: Story = {
	render: () => <Island component={GitHubIssueInputDemo} props={{ value: URL }} />,
}

export const ReactIssueLoading: Story = { render: () => <GitHubIssueInput value="482" isFetching onChange={noop} /> }
export const PortIssueLoading: Story = {
	render: () => <Island component={GitHubIssueInputDemo} props={{ value: '482', isFetching: true }} />,
}

export const ReactIssueMismatch: Story = { render: () => <GitHubIssueInput value="482" error={MISMATCH} onChange={noop} /> }
export const PortIssueMismatch: Story = {
	render: () => <Island component={GitHubIssueInputDemo} props={{ value: '482', error: MISMATCH }} />,
}

export const ReactIssueDisabled: Story = { render: () => <GitHubIssueInput value="" disabled onChange={noop} /> }
export const PortIssueDisabled: Story = {
	render: () => <Island component={GitHubIssueInputDemo} props={{ value: '', disabled: true }} />,
}

export const ReactPickerRemembered: Story = {
	render: () => (
		<GitHubRepositoryPicker repositories={repositories} selectedRepositoryId="101" onSelect={noop} />
	),
}
export const PortPickerRemembered: Story = {
	render: () => (
		<Island component={GitHubRepositoryPickerDemo} props={{ repositories, selectedRepositoryId: '101' }} />
	),
}

export const ReactPickerNone: Story = {
	render: () => <GitHubRepositoryPicker repositories={repositories} selectedRepositoryId={null} onSelect={noop} />,
}
export const PortPickerNone: Story = {
	render: () => (
		<Island component={GitHubRepositoryPickerDemo} props={{ repositories, selectedRepositoryId: null }} />
	),
}

export const ReactPickerPublic: Story = {
	render: () => <GitHubRepositoryPicker repositories={repositories} selectedRepositoryId="102" onSelect={noop} />,
}
export const PortPickerPublic: Story = {
	render: () => (
		<Island component={GitHubRepositoryPickerDemo} props={{ repositories, selectedRepositoryId: '102' }} />
	),
}

export const ReactPickerEmpty: Story = {
	render: () => <GitHubRepositoryPicker repositories={[]} selectedRepositoryId={null} onSelect={noop} />,
}
export const PortPickerEmpty: Story = {
	render: () => <Island component={GitHubRepositoryPickerDemo} props={{ repositories: [], selectedRepositoryId: null }} />,
}

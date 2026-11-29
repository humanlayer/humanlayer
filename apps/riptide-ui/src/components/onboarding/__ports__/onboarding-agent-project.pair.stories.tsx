import type { ProjectV2 } from '@humanlayer/riptide-api-contract/api/projects-v2/schemas'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import type { AgentFailure } from '../agent-setup/agent-status'
import { AgentFailureDetails } from '../agent-setup/AgentFailureDetails'
import { OnboardingProjectList } from '../CreateFirstProjectStep'
import { AgentFailureDemo, ProjectListDemo } from './onboarding-agent-project.pair.ui'

const meta = {
	title: 'Ports/OnboardingAgentProject',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[520px] max-w-full p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const NOT_FOUND = { reason: 'not_found', details: 'claude: command not found\nPATH=/usr/bin' } as AgentFailure
const UNSUPPORTED = { reason: 'unsupported_version' } as AgentFailure

const PROJECTS = [
	{
		id: '5f7a0d0e-0000-4000-8000-000000000001',
		name: 'HumanLayer',
		description: 'The monorepo',
		repositories: [],
	},
	{ id: '5f7a0d0e-0000-4000-8000-000000000002', name: 'Docs', description: null, repositories: [] },
] as unknown as ProjectV2[]

const AgentWrap = ({ children }: { children: React.ReactNode }) => (
	<div className="space-y-2 text-sm text-muted-foreground">{children}</div>
)

export const ReactAgentNotFound: Story = {
	render: () => (
		<AgentWrap>
			<AgentFailureDetails
				agent="claude"
				failure={NOT_FOUND}
				localHostId={null}
				installationSource={null}
				onCheck={noop}
			/>
		</AgentWrap>
	),
}
export const PortAgentNotFound: Story = {
	render: () => (
		<Island
			component={AgentFailureDemo}
			props={{ agent: 'claude', failure: NOT_FOUND, installationSource: null }}
		/>
	),
}

export const ReactAgentUnsupported: Story = {
	render: () => (
		<AgentWrap>
			<AgentFailureDetails
				agent="claude"
				failure={UNSUPPORTED}
				localHostId={null}
				installationSource="npm"
				onCheck={noop}
			/>
		</AgentWrap>
	),
}
export const PortAgentUnsupported: Story = {
	render: () => (
		<Island
			component={AgentFailureDemo}
			props={{ agent: 'claude', failure: UNSUPPORTED, installationSource: 'npm' }}
		/>
	),
}

export const ReactProjectList: Story = {
	render: () => (
		<OnboardingProjectList
			projects={PROJECTS}
			selectedProjectId={PROJECTS[0]?.id ?? null}
			onSelectProject={noop}
			onConfigureProject={noop}
			onArchiveProject={noop}
		/>
	),
}
export const PortProjectList: Story = {
	render: () => (
		<Island
			component={ProjectListDemo}
			props={{ projects: PROJECTS, selectedProjectId: PROJECTS[0]?.id ?? null }}
		/>
	),
}

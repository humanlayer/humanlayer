import type { WorkspaceView } from '@humanlayer/db/utils/workspace-view'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { userEvent } from '@storybook/test'

import type { OrgMember } from '@/hooks/useOrgMembers'

import { TaskSummaryPure as ReactTaskSummaryPure, type TaskSummaryPureProps, type TaskSummaryTask } from '../TaskSummary'
import { TaskSummaryPure } from '../TaskSummary.ui'

const meta = { title: 'Ports/TaskSummary', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const TASK: TaskSummaryTask = {
	id: '123e4567-e89b-12d3-a456-426614174000',
	name: 'Implement task summary cleanup',
	slug: 'implement-task-summary-cleanup',
	default_working_directory: '/Users/demo/projects/syncopate',
	organization_id: 'org-mock-id',
	resource_owner_user_id: 'user-mock-owner-id',
	workspace_state: null,
	workspace_spec: null,
	auto_advance_questions_to_research: false,
	auto_advance_research_to_design: false,
	auto_advance_plan_to_worktree: false,
	auto_advance_worktree_to_implementation: false,
	auto_advance_implementation_to_pr: false,
	slack_notifications_muted: false,
}

const RECENT = ['/Users/demo/projects/syncopate', '/Users/demo/wt/syncopate/deslop-unused-vars']

const MEMBERS: OrgMember[] = [
	{ id: 'm1', email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' },
	{ id: 'm2', email: 'grace@example.com', firstName: 'Grace', lastName: 'Hopper' },
	{ id: 'm3', email: 'linus@example.com' },
]

const MULTI_REPO: WorkspaceView = {
	source: 'workspace_spec',
	workspaceBaseDirectory: '/Users/demo/wt/workspace',
	setupBlocksFirstSession: false,
	repos: [
		{
			localPath: '/Users/demo/code/api',
			relativePath: 'api',
			targetPath: '/Users/demo/wt/workspace/api',
			materialized: true,
			sourceRef: 'main',
			branch: 'feature',
			primary: true,
		},
		{
			localPath: '/Users/demo/code/web',
			relativePath: 'web',
			targetPath: '/Users/demo/wt/workspace/web',
			materialized: true,
			sourceRef: 'main',
			branch: 'feature',
			primary: false,
		},
	],
}

// The data props both versions share; the React callbacks and the port's flags come from them.
interface Variant {
	task?: Partial<TaskSummaryTask>
	workspaceView?: WorkspaceView | null
	nextStepType?: string | null
	hideActionsAndArtifacts?: boolean
	workspaceSetupStatus?: 'ready' | 'setting_up' | 'needs_attention'
	isSharedWithOrg?: boolean
	isOwner?: boolean
	showSlackNotificationControl?: boolean
	slackNotificationsMuted?: boolean
	isEditHidden?: boolean
	isCreateSessionHidden?: boolean
	ownerDisplayName?: string
	ownerInitials?: string
	participantMembers?: OrgMember[]
	canReassignOwner?: boolean
	displayWorkingDirectory?: string | null
	canToggleTerminal?: boolean
	isTerminalOpen?: boolean
}

const noop = () => undefined

const reactProps = (variant: Variant): TaskSummaryPureProps => ({
	task: { ...TASK, ...variant.task },
	workspaceView: variant.workspaceView ?? null,
	recentDirectories: RECENT,
	nextStepType: variant.nextStepType ?? null,
	hideActionsAndArtifacts: variant.hideActionsAndArtifacts ?? false,
	workspaceSetupStatus: variant.workspaceSetupStatus,
	isSharedWithOrg: variant.isSharedWithOrg ?? false,
	isOwner: variant.isOwner ?? true,
	onOpenPermissionsDialog: noop,
	showSlackNotificationControl: variant.showSlackNotificationControl ?? false,
	slackNotificationsMuted: variant.slackNotificationsMuted ?? false,
	onToggleSlackNotifications: noop,
	isEditHidden: variant.isEditHidden ?? false,
	isCreateSessionHidden: variant.isCreateSessionHidden ?? false,
	ownerDisplayName: variant.ownerDisplayName,
	ownerInitials: variant.ownerInitials,
	participantMembers: variant.participantMembers ?? [],
	onOpenOwnerReassignment: variant.canReassignOwner ? noop : undefined,
	displayWorkingDirectory:
		variant.displayWorkingDirectory === undefined ? TASK.default_working_directory : variant.displayWorkingDirectory,
	onSaveName: noop,
	onSaveDirectory: noop,
	onCopyDirectory: noop,
	onOpenDirectory: noop,
	onWorkspaceFocus: noop,
	onToggleTerminal: variant.canToggleTerminal ? noop : null,
	isTerminalOpen: variant.isTerminalOpen ?? false,
	onCreateSession: noop,
	onProceedToNextStep: noop,
})

const portProps = (variant: Variant) => ({
	task: { ...TASK, ...variant.task },
	workspaceView: variant.workspaceView ?? null,
	recentDirectories: RECENT,
	nextStepType: variant.nextStepType ?? null,
	hideActionsAndArtifacts: variant.hideActionsAndArtifacts ?? false,
	workspaceSetupStatus: variant.workspaceSetupStatus,
	isSharedWithOrg: variant.isSharedWithOrg ?? false,
	isOwner: variant.isOwner ?? true,
	showSlackNotificationControl: variant.showSlackNotificationControl ?? false,
	slackNotificationsMuted: variant.slackNotificationsMuted ?? false,
	isEditHidden: variant.isEditHidden ?? false,
	isCreateSessionHidden: variant.isCreateSessionHidden ?? false,
	ownerDisplayName: variant.ownerDisplayName,
	ownerInitials: variant.ownerInitials,
	participantMembers: variant.participantMembers ?? [],
	canReassignOwner: variant.canReassignOwner ?? false,
	displayWorkingDirectory:
		variant.displayWorkingDirectory === undefined ? TASK.default_working_directory : variant.displayWorkingDirectory,
	canToggleTerminal: variant.canToggleTerminal ?? false,
	isTerminalOpen: variant.isTerminalOpen ?? false,
})

const Frame = ({ children }: { children: React.ReactNode }) => <div className="h-96 w-[900px] p-4">{children}</div>

const withReact = (variant: Variant, play?: Story['play']): Story => ({
	render: () => (
		<Frame>
			<ReactTaskSummaryPure {...reactProps(variant)} />
		</Frame>
	),
	play,
})

const withPort = (variant: Variant, play?: Story['play']): Story => ({
	render: () => (
		<Frame>
			<Island component={TaskSummaryPure} props={portProps(variant)} />
		</Frame>
	),
	play,
})

const findButton = async (canvasElement: HTMLElement, label: string) => {
	for (let attempt = 0; attempt < 100; attempt += 1) {
		const button = canvasElement.querySelector(`button[aria-label="${label}"]`)
		if (button !== null) {
			return button
		}
		await new Promise((resolve) => setTimeout(resolve, 20))
	}
	return null
}

const clickButton =
	(label: string): Story['play'] =>
	async ({ canvasElement }) => {
		const button = await findButton(canvasElement, label)
		if (button !== null) {
			await userEvent.click(button)
			await new Promise((resolve) => setTimeout(resolve, 400))
		}
	}

const DEFAULT: Variant = {}
const SHARED: Variant = { isSharedWithOrg: true }
const NEXT_STEP: Variant = { nextStepType: 'research' }
const READ_ONLY: Variant = {
	isOwner: false,
	isEditHidden: true,
	isCreateSessionHidden: true,
	ownerDisplayName: 'Ada Lovelace',
	ownerInitials: 'AL',
	participantMembers: MEMBERS,
}
const OWNER_REASSIGN: Variant = {
	ownerDisplayName: 'Ada Lovelace',
	ownerInitials: 'AL',
	canReassignOwner: true,
	participantMembers: MEMBERS,
	isSharedWithOrg: true,
}
const SLACK: Variant = { showSlackNotificationControl: true }
const SLACK_MUTED: Variant = { showSlackNotificationControl: true, slackNotificationsMuted: true }
const MULTI: Variant = {
	workspaceView: MULTI_REPO,
	workspaceSetupStatus: 'ready',
	canToggleTerminal: true,
	nextStepType: 'plan',
}
const SETTING_UP: Variant = { workspaceView: MULTI_REPO, workspaceSetupStatus: 'setting_up' }
const NEEDS_ATTENTION: Variant = { workspaceView: MULTI_REPO, workspaceSetupStatus: 'needs_attention' }
const TICKET: Variant = {
	task: { ticket_id: 'ENG-1234', ticket_url: 'https://linear.app/example/issue/ENG-1234', workflow_type: 'rpi' },
	hideActionsAndArtifacts: true,
}
const TICKET_PLAIN: Variant = { task: { ticket_id: 'ENG-99', workflow_type: 'prd_tdd' } }
const NO_DIRECTORY: Variant = { displayWorkingDirectory: null }
const TERMINAL_OPEN: Variant = { canToggleTerminal: true, isTerminalOpen: true }

export const ReactDefault: Story = withReact(DEFAULT)
export const PortDefault: Story = withPort(DEFAULT)
export const ReactShared: Story = withReact(SHARED)
export const PortShared: Story = withPort(SHARED)
export const ReactNextStep: Story = withReact(NEXT_STEP)
export const PortNextStep: Story = withPort(NEXT_STEP)
export const ReactReadOnly: Story = withReact(READ_ONLY)
export const PortReadOnly: Story = withPort(READ_ONLY)
export const ReactOwnerReassign: Story = withReact(OWNER_REASSIGN)
export const PortOwnerReassign: Story = withPort(OWNER_REASSIGN)
export const ReactSlack: Story = withReact(SLACK)
export const PortSlack: Story = withPort(SLACK)
export const ReactSlackMuted: Story = withReact(SLACK_MUTED)
export const PortSlackMuted: Story = withPort(SLACK_MUTED)
export const ReactMultiRepo: Story = withReact(MULTI)
export const PortMultiRepo: Story = withPort(MULTI)
export const ReactSettingUp: Story = withReact(SETTING_UP)
export const PortSettingUp: Story = withPort(SETTING_UP)
export const ReactNeedsAttention: Story = withReact(NEEDS_ATTENTION)
export const PortNeedsAttention: Story = withPort(NEEDS_ATTENTION)
export const ReactTicket: Story = withReact(TICKET)
export const PortTicket: Story = withPort(TICKET)
export const ReactTicketPlain: Story = withReact(TICKET_PLAIN)
export const PortTicketPlain: Story = withPort(TICKET_PLAIN)
export const ReactNoDirectory: Story = withReact(NO_DIRECTORY)
export const PortNoDirectory: Story = withPort(NO_DIRECTORY)
export const ReactTerminalOpen: Story = withReact(TERMINAL_OPEN)
export const PortTerminalOpen: Story = withPort(TERMINAL_OPEN)
export const ReactRenaming: Story = withReact(DEFAULT, clickButton('Rename task'))
export const PortRenaming: Story = withPort(DEFAULT, clickButton('Rename task'))
export const ReactEditingDirectory: Story = withReact(DEFAULT, clickButton('Edit directory'))
export const PortEditingDirectory: Story = withPort(DEFAULT, clickButton('Edit directory'))

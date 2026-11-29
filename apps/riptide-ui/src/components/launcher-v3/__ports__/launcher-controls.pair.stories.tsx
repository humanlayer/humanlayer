import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useForm } from 'react-hook-form'

import { LauncherSuggestionChips, type LauncherSuggestionChip } from '../chips/LauncherSuggestionChips'
import { LauncherAutoAdvanceControlWired } from '../controls/LauncherAutoAdvanceControlWired'
import { LauncherHostStateNotice } from '../controls/LauncherHostStateNotice'
import { LauncherWorkflowControlWired } from '../controls/LauncherWorkflowControlWired'
import { LauncherWorkflowControl } from '../controls/LauncherWorkflowControlWired.ui'
import { LauncherRecentDrafts, type LauncherRecentDraft } from '../drafts/LauncherRecentDrafts'
import {
	LauncherAutoAdvanceDemo,
	LauncherHostStateNoticeDemo,
	LauncherRecentDraftsDemo,
	LauncherSuggestionChipsDemo,
} from './launcher-controls.pair.ui'

const meta = {
	title: 'Ports/LauncherControls',
	parameters: { layout: 'centered' },
	decorators: [
		(Story) => (
			<div className="w-[560px] max-w-full p-4">
				<Story />
			</div>
		),
	],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const chips: LauncherSuggestionChip[] = [
	{ id: 'linear', label: 'Connect Linear', kind: 'integration' },
	{ id: 'host', label: 'Add a host', kind: 'host' },
]

const drafts: LauncherRecentDraft[] = [
	{ id: 'a', text: 'Fix the flaky login test', timeLabel: '2m ago' },
	{ id: 'b', text: 'Draft without a time', timeLabel: '' },
]

type WorkflowType = 'outline_only' | 'prd_tdd' | 'freeform' | 'oneshot'

function ReactWorkflow({
	workflowType,
	autoAdvance,
	presentation,
	disabled,
}: {
	workflowType: WorkflowType
	autoAdvance: boolean
	presentation: 'named' | 'task-size'
	disabled?: boolean
}) {
	const form = useForm({
		// SAFETY: a story: only the four fields this control reads are given.
		defaultValues: { workflowType, autoAdvance, workflowPresentation: presentation, graphRevealed: false } as never,
	})
	return <LauncherWorkflowControlWired control={form.control as never} disabled={disabled} />
}

function ReactAutoAdvance({
	workflowType,
	autoAdvance,
	disabled,
}: {
	workflowType: WorkflowType
	autoAdvance: boolean
	disabled?: boolean
}) {
	const form = useForm({ defaultValues: { workflowType, autoAdvance } as never })
	return <LauncherAutoAdvanceControlWired control={form.control as never} disabled={disabled} />
}

export const ReactChips: Story = {
	render: () => (
		<LauncherSuggestionChips chips={chips} onSelectChip={noop} onDismissChip={noop} />
	),
}
export const PortChips: Story = { render: () => <Island component={LauncherSuggestionChipsDemo} props={{ chips }} /> }
export const ReactChipsDisabled: Story = {
	render: () => <LauncherSuggestionChips chips={chips} disabled onSelectChip={noop} onDismissChip={noop} />,
}
export const PortChipsDisabled: Story = {
	render: () => <Island component={LauncherSuggestionChipsDemo} props={{ chips, disabled: true }} />,
}

export const ReactNoticeOffline: Story = {
	render: () => <LauncherHostStateNotice state="offline" message="This host is offline." />,
}
export const PortNoticeOffline: Story = {
	render: () => <Island component={LauncherHostStateNoticeDemo} props={{ state: 'offline', message: 'This host is offline.' }} />,
}
export const ReactNoticeStarting: Story = {
	render: () => <LauncherHostStateNotice state="starting" message="Waiting for the host to start." />,
}
export const PortNoticeStarting: Story = {
	render: () => (
		<Island component={LauncherHostStateNoticeDemo} props={{ state: 'starting', message: 'Waiting for the host to start.' }} />
	),
}

export const ReactDrafts: Story = {
	render: () => (
		<LauncherRecentDrafts
			drafts={drafts}
			visible
			onRestore={noop}
			onArchive={noop}
			onViewAll={noop}
		/>
	),
}
export const PortDrafts: Story = {
	render: () => <Island component={LauncherRecentDraftsDemo} props={{ drafts, visible: true }} />,
}
export const ReactDraftsDisabled: Story = {
	render: () => (
		<LauncherRecentDrafts drafts={drafts} visible disabled onRestore={noop} onArchive={noop} onViewAll={noop} />
	),
}
export const PortDraftsDisabled: Story = {
	render: () => <Island component={LauncherRecentDraftsDemo} props={{ drafts, visible: true, disabled: true }} />,
}

export const ReactWorkflowNamed: Story = {
	render: () => <ReactWorkflow workflowType="outline_only" autoAdvance presentation="named" />,
}
export const PortWorkflowNamed: Story = {
	render: () => (
		<Island
			component={LauncherWorkflowControl}
			props={{ workflowType: 'outline_only', autoAdvance: true, presentation: 'named' }}
		/>
	),
}
export const ReactWorkflowTaskSize: Story = {
	render: () => <ReactWorkflow workflowType="oneshot" autoAdvance={false} presentation="task-size" />,
}
export const PortWorkflowTaskSize: Story = {
	render: () => (
		<Island
			component={LauncherWorkflowControl}
			props={{ workflowType: 'oneshot', autoAdvance: false, presentation: 'task-size' }}
		/>
	),
}
export const ReactWorkflowDisabled: Story = {
	render: () => <ReactWorkflow workflowType="prd_tdd" autoAdvance presentation="named" disabled />,
}
export const PortWorkflowDisabled: Story = {
	render: () => (
		<Island
			component={LauncherWorkflowControl}
			props={{ workflowType: 'prd_tdd', autoAdvance: true, presentation: 'named', disabled: true }}
		/>
	),
}

export const ReactAutoAdvanceOn: Story = {
	render: () => <ReactAutoAdvance workflowType="outline_only" autoAdvance />,
}
export const PortAutoAdvanceOn: Story = {
	render: () => (
		<Island component={LauncherAutoAdvanceDemo} props={{ workflowType: 'outline_only', autoAdvance: true }} />
	),
}
export const ReactAutoAdvanceOff: Story = {
	render: () => <ReactAutoAdvance workflowType="freeform" autoAdvance={false} />,
}
export const PortAutoAdvanceOff: Story = {
	render: () => (
		<Island component={LauncherAutoAdvanceDemo} props={{ workflowType: 'freeform', autoAdvance: false }} />
	),
}
export const ReactAutoAdvanceDisabled: Story = {
	render: () => <ReactAutoAdvance workflowType="prd_tdd" autoAdvance disabled />,
}
export const PortAutoAdvanceDisabled: Story = {
	render: () => (
		<Island
			component={LauncherAutoAdvanceDemo}
			props={{ workflowType: 'prd_tdd', autoAdvance: true, disabled: true }}
		/>
	),
}

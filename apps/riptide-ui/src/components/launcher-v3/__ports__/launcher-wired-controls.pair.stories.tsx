import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { useForm } from 'react-hook-form'

import { LauncherPermissionControlWired } from '../controls/LauncherPermissionControlWired'
import { LauncherPermissionControlWired as LauncherPermissionControlWiredPort } from '../controls/LauncherPermissionControlWired.ui'
import { LauncherWorkflowGraphWired } from '../workflow/LauncherWorkflowGraphWired'
import { LauncherWorkflowGraphWired as LauncherWorkflowGraphWiredPort } from '../workflow/LauncherWorkflowGraphWired.ui'

const meta = {
	title: 'Ports/LauncherWiredControls',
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

function ReactPermission({
	agent,
	permissionsMode,
	disabled,
}: {
	agent: string
	permissionsMode: string
	disabled?: boolean
}) {
	// SAFETY: a story: only the two fields this control reads are given.
	const form = useForm({ defaultValues: { agent, permissionsMode } as never })
	return <LauncherPermissionControlWired control={form.control as never} disabled={disabled} />
}

// The React control writes the form on a pick; the port's parent does the same.
function PortPermission({ agent, permissionsMode }: { agent: string; permissionsMode: string }) {
	const [mode, setMode] = useState(permissionsMode)
	return (
		<Island
			component={LauncherPermissionControlWiredPort}
			// SAFETY: a story: the strings are an agent and a permission mode.
			props={{ agent: agent as never, permissionsMode: mode as never, disabled: false }}
			onEmit={(event) => {
				if (event._tag === 'Picked') setMode(event.mode)
			}}
		/>
	)
}

function ReactGraph({
	workflowType,
	autoAdvance,
	graphRevealed,
}: {
	workflowType: string
	autoAdvance: boolean
	graphRevealed: boolean
}) {
	// SAFETY: a story: only the four fields this control reads are given.
	const form = useForm({ defaultValues: { workflowType, autoAdvance, worktreeTiming: 'later', graphRevealed } as never })
	return <LauncherWorkflowGraphWired control={form.control as never} />
}

export const ReactPermissionDefault: Story = {
	render: () => <ReactPermission agent="claude" permissionsMode="default" />,
}
export const PortPermissionDefault: Story = {
	render: () => <PortPermission agent="claude" permissionsMode="default" />,
}
export const ReactPermissionBypass: Story = {
	render: () => <ReactPermission agent="claude" permissionsMode="bypass" />,
}
export const PortPermissionBypass: Story = {
	render: () => <PortPermission agent="claude" permissionsMode="bypass" />,
}
export const ReactPermissionConstrained: Story = {
	render: () => <ReactPermission agent="codelayer" permissionsMode="default" />,
}
export const PortPermissionConstrained: Story = {
	render: () => <PortPermission agent="codelayer" permissionsMode="default" />,
}
export const ReactPermissionDisabled: Story = {
	render: () => <ReactPermission agent="claude" permissionsMode="accept_edits" disabled />,
}
export const PortPermissionDisabled: Story = {
	render: () => (
		<Island
			component={LauncherPermissionControlWiredPort}
			props={{ agent: 'claude', permissionsMode: 'accept_edits', disabled: true }}
		/>
	),
}

export const ReactGraphRevealed: Story = {
	render: () => <ReactGraph workflowType="outline_only" autoAdvance graphRevealed />,
}
export const PortGraphRevealed: Story = {
	render: () => (
		<Island
			component={LauncherWorkflowGraphWiredPort}
			props={{ workflowType: 'outline_only', autoAdvance: true, worktreeTiming: 'later', graphRevealed: true }}
		/>
	),
}
export const ReactGraphHidden: Story = {
	render: () => <ReactGraph workflowType="outline_only" autoAdvance graphRevealed={false} />,
}
export const PortGraphHidden: Story = {
	render: () => (
		<Island
			component={LauncherWorkflowGraphWiredPort}
			props={{ workflowType: 'outline_only', autoAdvance: true, worktreeTiming: 'later', graphRevealed: false }}
		/>
	),
}

import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { ChevronsRight, ShieldOff, SkipForward } from 'lucide-react'

import { MobileInput } from '../MobileInput'
import { MobileWorkspaceSetupSummary } from '../MobileWorkspaceSetupSummary'
import { type MobileInputCaseName, mobileInputCase } from './mobile-pure.pair.config'
import { MobileInputPairDemo, MobileWorkspaceSetupSummaryPairDemo } from './mobile-pure.pair.ui'

const meta = {
	title: 'Ports/MobilePure',
	parameters: { layout: 'fullscreen', viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const CONTROL_ICONS = {
	shield: <ShieldOff className="h-4 w-4" />,
	chevrons: <ChevronsRight className="h-4 w-4" />,
	skip: <SkipForward className="h-4 w-4" />,
}

function ReactInput({ name }: { name: MobileInputCaseName }) {
	const config = mobileInputCase(name)
	return (
		<div className="flex h-dvh flex-col bg-background">
			<div className="flex-1" />
			<MobileInput
				value={config.value}
				onChange={noop}
				onSend={noop}
				statusLabel={config.statusLabel}
				statusTone={config.statusTone}
				submitMode={config.submitMode}
				disabled={config.disabled}
				submitDisabled={config.submitDisabled}
				modelLabel={config.modelLabel}
				onModelClick={config.modelLabel === undefined ? undefined : noop}
				showEffort={config.showEffort}
				effortLabel={config.effortLabel}
				onEffortClick={config.showEffort ? noop : undefined}
				showFastMode={config.showFastMode}
				fastModeEnabled={config.fastModeEnabled}
				fastModeDisabled={config.fastModeDisabled}
				onFastModeToggle={config.showFastMode ? noop : undefined}
				contextCounter={config.counter === undefined ? undefined : <span className="text-xs">{config.counter}</span>}
				infoRow={
					config.infoRow === undefined ? undefined : (
						<span className="font-mono text-xs uppercase tracking-wider text-[var(--terminal-error)]">
							{config.infoRow}
						</span>
					)
				}
				controls={config.controls?.map((control) => ({
					id: control.id,
					label: control.label,
					icon: CONTROL_ICONS[control.icon],
					active: control.active,
					tone: control.tone,
					onClick: noop,
				}))}
				actionButtons={config.actionLabels?.map((label) => (
					<button key={label} type="button" className="border px-2 text-xs">
						{label}
					</button>
				))}
				attachments={config.attachments}
				onRemoveAttachment={config.attachments === undefined ? undefined : noop}
				pendingUploadCount={config.pendingUploadCount}
				onInterrupt={config.withInterrupt ? noop : undefined}
				interruptDisabled={config.interruptDisabled}
				denyMode={config.denyMode}
				onCancelDeny={config.denyMode ? noop : undefined}
				commentsCount={config.commentsCount}
				onSendComments={config.commentsCount === undefined ? undefined : noop}
			/>
		</div>
	)
}

const PortInput = ({ name }: { name: MobileInputCaseName }) => <Island component={MobileInputPairDemo} props={{ name }} />

export const ReactInputEmpty: Story = { render: () => <ReactInput name="empty" /> }
export const PortInputEmpty: Story = { render: () => <PortInput name="empty" /> }
export const ReactInputTyped: Story = { render: () => <ReactInput name="typed" /> }
export const PortInputTyped: Story = { render: () => <PortInput name="typed" /> }
export const ReactInputPills: Story = { render: () => <ReactInput name="pills" /> }
export const PortInputPills: Story = { render: () => <PortInput name="pills" /> }
export const ReactInputQueue: Story = { render: () => <ReactInput name="queue" /> }
export const PortInputQueue: Story = { render: () => <PortInput name="queue" /> }
export const ReactInputQueueEmpty: Story = { render: () => <ReactInput name="queueEmpty" /> }
export const PortInputQueueEmpty: Story = { render: () => <PortInput name="queueEmpty" /> }
export const ReactInputDeny: Story = { render: () => <ReactInput name="deny" /> }
export const PortInputDeny: Story = { render: () => <PortInput name="deny" /> }
export const ReactInputAttachments: Story = { render: () => <ReactInput name="attachments" /> }
export const PortInputAttachments: Story = { render: () => <PortInput name="attachments" /> }
export const ReactInputControls: Story = { render: () => <ReactInput name="controls" /> }
export const PortInputControls: Story = { render: () => <PortInput name="controls" /> }
export const ReactInputActionButtons: Story = { render: () => <ReactInput name="actionButtons" /> }
export const PortInputActionButtons: Story = { render: () => <PortInput name="actionButtons" /> }
export const ReactInputDisabled: Story = { render: () => <ReactInput name="disabled" /> }
export const PortInputDisabled: Story = { render: () => <PortInput name="disabled" /> }

const SUMMARIES = [
	{ state: 'queued', stage: 'setup_requested', hostName: "Kyle's Mac" },
	{ state: 'running', stage: 'setup_command', hostName: "Kyle's Mac" },
	{ state: 'failed', stage: 'setup_command', message: 'bun install exited with code 1', hostName: "Kyle's Mac" },
	{ state: 'ready', stage: 'done', hostName: "Kyle's Mac" },
	{ state: 'waiting' },
] as const

export const ReactSummaryQueued: Story = { render: () => <MobileWorkspaceSetupSummary {...SUMMARIES[0]} /> }
export const PortSummaryQueued: Story = {
	render: () => <Island component={MobileWorkspaceSetupSummaryPairDemo} props={SUMMARIES[0]} />,
}
export const ReactSummaryRunning: Story = { render: () => <MobileWorkspaceSetupSummary {...SUMMARIES[1]} /> }
export const PortSummaryRunning: Story = {
	render: () => <Island component={MobileWorkspaceSetupSummaryPairDemo} props={SUMMARIES[1]} />,
}
export const ReactSummaryFailed: Story = { render: () => <MobileWorkspaceSetupSummary {...SUMMARIES[2]} /> }
export const PortSummaryFailed: Story = {
	render: () => <Island component={MobileWorkspaceSetupSummaryPairDemo} props={SUMMARIES[2]} />,
}
export const ReactSummaryReady: Story = { render: () => <MobileWorkspaceSetupSummary {...SUMMARIES[3]} /> }
export const PortSummaryReady: Story = {
	render: () => <Island component={MobileWorkspaceSetupSummaryPairDemo} props={SUMMARIES[3]} />,
}
export const ReactSummaryWaiting: Story = { render: () => <MobileWorkspaceSetupSummary {...SUMMARIES[4]} /> }
export const PortSummaryWaiting: Story = {
	render: () => <Island component={MobileWorkspaceSetupSummaryPairDemo} props={SUMMARIES[4]} />,
}

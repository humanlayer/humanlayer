import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'

import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { useTaskSettingsStore } from '@/hooks/stores/taskSettingsStore'

import type { Workflow, WorkspaceTiming } from '../shared'
import { WorkflowSidebarSection } from '../WorkflowSidebarSection'
import { ReactWorkflowSidebarSection } from './ReactWorkflowSidebarSection.reference'

interface HarnessProps {
	workflow: Workflow
	workspaceTiming: WorkspaceTiming
	autoAdvance: boolean
	children: ReactNode
}

// The section reads the form from the store and the auto-advance switches from the settings store.
function Harness({ workflow, workspaceTiming, autoAdvance, children }: HarnessProps) {
	const form = useForm<NewTaskFormV2Input>({
		// SAFETY: the section reads only `workflow` and `workspaceTiming`.
		defaultValues: { workflow, workspaceTiming } as NewTaskFormV2Input,
	})
	useNewTaskFormStore.setState({ form })
	useTaskSettingsStore.setState({
		autoAdvanceResearchToDesign: autoAdvance,
		autoAdvanceStructureOutlineToPR: autoAdvance,
		autoAdvanceImplementationToPR: autoAdvance,
	})
	return <div className="grid h-[900px] w-[360px] items-start">{children}</div>
}

const meta = {
	title: 'Ports/WorkflowSidebarSection',
	parameters: { layout: 'padded' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactRpiLater: Story = {
	render: () => (
		<Harness workflow="rpi" workspaceTiming="later" autoAdvance>
			<ReactWorkflowSidebarSection />
		</Harness>
	),
}
export const PortRpiLater: Story = {
	render: () => (
		<Harness workflow="rpi" workspaceTiming="later" autoAdvance>
			<WorkflowSidebarSection />
		</Harness>
	),
}

export const ReactPrdNow: Story = {
	render: () => (
		<Harness workflow="prd_tdd" workspaceTiming="now" autoAdvance={false}>
			<ReactWorkflowSidebarSection />
		</Harness>
	),
}
export const PortPrdNow: Story = {
	render: () => (
		<Harness workflow="prd_tdd" workspaceTiming="now" autoAdvance={false}>
			<WorkflowSidebarSection />
		</Harness>
	),
}

export const ReactOneshot: Story = {
	render: () => (
		<Harness workflow="oneshot" workspaceTiming="never" autoAdvance>
			<ReactWorkflowSidebarSection />
		</Harness>
	),
}
export const PortOneshot: Story = {
	render: () => (
		<Harness workflow="oneshot" workspaceTiming="never" autoAdvance>
			<WorkflowSidebarSection />
		</Harness>
	),
}

export const ReactFreeform: Story = {
	render: () => (
		<Harness workflow="freeform" workspaceTiming="later" autoAdvance={false}>
			<ReactWorkflowSidebarSection />
		</Harness>
	),
}
export const PortFreeform: Story = {
	render: () => (
		<Harness workflow="freeform" workspaceTiming="later" autoAdvance={false}>
			<WorkflowSidebarSection />
		</Harness>
	),
}

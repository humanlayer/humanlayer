import type { Meta, StoryObj } from '@storybook/react'
import type { ReactNode } from 'react'

import { ForkDialog, HandoffDialog } from '@/minimalist/components/BranchDialogs'
import type { ModelOption } from '@/minimalist/lib/models'
import { UiProvider } from '@/minimalist/lib/ui-state'
import '@/minimalist/styles.css'

import { ReactHandoffDialog } from './ReactBranchDialogs.reference'
import { ReactTextDialog } from './ReactTextDialog.reference'

const meta = { title: 'Ports/BranchDialogs', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="minimalist-ui" style={{ width: 640, height: 420, position: 'relative' }}>
		<UiProvider>{children}</UiProvider>
	</div>
)

const model: ModelOption = {
	agent: 'codelayer',
	value: 'gpt-5',
	label: 'GPT-5',
	efforts: ['medium'],
	defaultEffort: 'medium',
	fastMode: false,
	autoMode: false,
}
// SAFETY: the dialogs read the session only when they submit, and the story never submits.
const session = { id: 'session-1', coding_agent: 'claude', effort: null } as never

export const ReactHandoff: Story = {
	render: () => (
		<Frame>
			<ReactHandoffDialog model={model} onClose={() => {}} />
		</Frame>
	),
}
export const PortHandoff: Story = {
	render: () => (
		<Frame>
			<HandoffDialog session={session} model={model} onClose={() => {}} />
		</Frame>
	),
}

const forkText = 'Rewrite the migration so it keeps the old column.'
export const ReactFork: Story = {
	render: () => (
		<Frame>
			<ReactTextDialog
				title="Fork session"
				description="Start a new session with the earlier messages and this replacement prompt. Both sessions use the same files."
				initialValue={forkText}
				submitLabel="Fork session"
				multiline
				onSave={async () => {}}
				onClose={() => {}}
			/>
		</Frame>
	),
}
export const PortFork: Story = {
	render: () => (
		<Frame>
			<ForkDialog session={session} from={{ id: 'event-1', text: forkText }} onClose={() => {}} />
		</Frame>
	),
}

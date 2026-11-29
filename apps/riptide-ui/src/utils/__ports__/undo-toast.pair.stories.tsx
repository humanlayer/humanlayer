import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import { CodeLayerToastButtons } from '@/components/CodeLayerToastButtons'
import { DismissableToastTitle } from '@/components/DismissableToastTitle'

import { UndoToastAction, UndoToastTitle } from '../undoToast.ui'

const meta = { title: 'Ports/UndoToast', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

// The card sonner draws around a toast: the title and the action stack inside it.
function Card({ children }: { children: React.ReactNode }) {
	return <div className="w-[356px] border border-border bg-popover p-4 text-popover-foreground">{children}</div>
}

function ReactToast({ title, description }: { title: string; description: string }) {
	return (
		<Card>
			<DismissableToastTitle title={title} description={description} onDismiss={noop} />
			<CodeLayerToastButtons
				action={{
					label: (
						<span className="flex items-center gap-1">
							Undo
							<KeyboardShortcut size="xs">Z</KeyboardShortcut>
						</span>
					),
					onClick: noop,
				}}
				variant="default"
				toastId="undo-1"
			/>
		</Card>
	)
}

function PortToast({ title, description }: { title: string; description: string }) {
	return (
		<Card>
			<Island component={UndoToastTitle} props={{ title, description }} islandKey="undo-title" />
			<Island component={UndoToastAction} props={{ toastId: 'undo-1' }} islandKey="undo-action" />
		</Card>
	)
}

export const ReactDescribed: Story = {
	render: () => <ReactToast title="Session archived" description="Fix the login redirect" />,
}
export const PortDescribed: Story = {
	render: () => <PortToast title="Session archived" description="Fix the login redirect" />,
}
export const ReactBare: Story = { render: () => <ReactToast title="Task archived" description="" /> }
export const PortBare: Story = { render: () => <PortToast title="Task archived" description="" /> }

import { Island } from '@humanlayer/ui/effect-ui/Island'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import { HostRenameControl } from '../SessionInfoBar'
import { SessionInfoBar } from '../SessionInfoBar.ui'
import { HostRenameDemo } from './session-info-bar.pair.ui'
import { ReactSessionInfoBar } from './ReactSessionInfoBar.reference'

const meta = { title: 'Ports/SessionInfoBar', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

type Variant = {
	isColocated?: boolean
	canSendPrompt?: boolean
	focused?: boolean
	diffStyle?: 'split' | 'unified'
	labels?: { name: string; title: string }[]
}

const DIRECTORY = '/Users/dev/code/acme/web-app-with-a-fairly-long-directory-name/packages/frontend'

const prepare = (variant: Variant) => {
	useFocusStore.setState({ focusedArea: variant.focused ? FOCUSED_AREAS.MAIN : FOCUSED_AREAS.RIGHT_PANE })
	useSettingsStore.setState({ diffStyle: variant.diffStyle ?? 'unified' })
	// The port reads the task ticket through the sync context, which a story does not have.
	stageBridge(SyncBridge, null)
}

const Frame = ({ children }: { children: React.ReactNode }) => (
	<div className="w-[640px] border rounded bg-background font-mono">{children}</div>
)

const withReact = (variant: Variant): Story => ({
	render: () => {
		prepare(variant)
		return (
			<Frame>
				<ReactSessionInfoBar
					session={{ working_directory: DIRECTORY, labels: variant.labels ?? [] }}
					isColocated={variant.isColocated ?? true}
					canManageSession
					canSendPrompt={variant.canSendPrompt ?? true}
				/>
			</Frame>
		)
	},
})

const withPort = (variant: Variant): Story => ({
	render: () => {
		prepare(variant)
		return (
			<Frame>
				<Island
					component={SessionInfoBar}
					props={{
						taskId: null,
						workingDirectory: DIRECTORY,
						labels: variant.labels ?? [],
						canManageSession: true,
						canSendPrompt: variant.canSendPrompt ?? true,
						isColocated: variant.isColocated ?? true,
					}}
				/>
			</Frame>
		)
	},
})

const DEFAULT: Variant = {}
const REMOTE: Variant = { isColocated: false }
const READ_ONLY: Variant = { canSendPrompt: false, labels: [{ name: 'plan', title: 'Plan' }] }
const SPLIT_FOCUSED: Variant = { focused: true, diffStyle: 'split' }

export const ReactDefault = withReact(DEFAULT)
export const PortDefault = withPort(DEFAULT)
export const ReactRemote = withReact(REMOTE)
export const PortRemote = withPort(REMOTE)
export const ReactReadOnly = withReact(READ_ONLY)
export const PortReadOnly = withPort(READ_ONLY)
export const ReactSplitFocused = withReact(SPLIT_FOCUSED)
export const PortSplitFocused = withPort(SPLIT_FOCUSED)

function ReactHostRename({ initialOpen }: { initialOpen: boolean }) {
	const [open, setOpen] = useState(initialOpen)
	const [value, setValue] = useState(initialOpen ? 'dev-box' : '')
	return (
		<span className="inline-flex min-w-0 items-center gap-2">
			<HostRenameControl
				hostDisplayName="dev-box (a1b2c3)"
				renameOpen={open}
				renameValue={value}
				onOpenRename={() => {
					setValue('dev-box')
					setOpen(true)
				}}
				onOpenChange={setOpen}
				onRenameValueChange={setValue}
				onSaveRename={() => setOpen(false)}
			/>
			<span className="text-xs">badge</span>
		</span>
	)
}

const HostFrame = ({ children }: { children: React.ReactNode }) => (
	<div className="w-[640px] h-56 border rounded p-3 pl-72 bg-background">{children}</div>
)

export const ReactHostRenameClosed: Story = {
	render: () => (
		<HostFrame>
			<ReactHostRename initialOpen={false} />
		</HostFrame>
	),
}
export const PortHostRenameClosed: Story = {
	render: () => (
		<HostFrame>
			<Island component={HostRenameDemo} props={{ initialOpen: false }} />
		</HostFrame>
	),
}
export const ReactHostRenameOpen: Story = {
	render: () => (
		<HostFrame>
			<ReactHostRename initialOpen />
		</HostFrame>
	),
}
export const PortHostRenameOpen: Story = {
	render: () => (
		<HostFrame>
			<Island component={HostRenameDemo} props={{ initialOpen: true }} />
		</HostFrame>
	),
}

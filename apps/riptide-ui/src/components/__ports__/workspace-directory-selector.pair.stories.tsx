import type { Meta, StoryObj } from '@storybook/react'

import type { WorkspaceLaunchChoice } from '@/lib/workspace-launch'

import { WorkspaceDirectorySelector } from '../WorkspaceDirectorySelector'
import { ReactWorkspaceDirectorySelector } from './ReactWorkspaceDirectorySelector.reference'

const meta = { title: 'Ports/WorkspaceDirectorySelector', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const CHOICES: WorkspaceLaunchChoice[] = [
	{ path: '/work/acme', label: 'workspace root', kind: 'root', primary: false },
	{ path: '/work/acme/web', label: 'web', kind: 'repo', primary: true, description: 'The customer-facing app' },
	{ path: '/work/acme/api', label: 'api', kind: 'repo', primary: false },
]

const noop = () => {}

type Variant = {
	value?: string
	disabled?: boolean
	pendingWorkspaceSetup?: boolean
	placeholder?: string
}

const Frame = ({ children }: { children: React.ReactNode }) => (
	<div className="w-96 h-80 border rounded p-3 bg-background">{children}</div>
)

const withReact = (variant: Variant): Story => ({
	render: () => (
		<Frame>
			<ReactWorkspaceDirectorySelector choices={CHOICES} onChange={noop} onBlur={noop} {...variant} />
		</Frame>
	),
})

const withPort = (variant: Variant): Story => ({
	render: () => (
		<Frame>
			<WorkspaceDirectorySelector choices={CHOICES} onChange={noop} onBlur={noop} {...variant} />
		</Frame>
	),
})

const PLACEHOLDER: Variant = {}
const ROOT: Variant = { value: '/work/acme' }
const PRIMARY_REPO: Variant = { value: '/work/acme/web' }
const PENDING: Variant = { value: '/work/acme/api', pendingWorkspaceSetup: true }
const CUSTOM: Variant = { value: '/somewhere/else' }
const DISABLED: Variant = { value: '/work/acme/web', disabled: true }

export const ReactPlaceholder = withReact(PLACEHOLDER)
export const PortPlaceholder = withPort(PLACEHOLDER)
export const ReactRoot = withReact(ROOT)
export const PortRoot = withPort(ROOT)
export const ReactPrimaryRepo = withReact(PRIMARY_REPO)
export const PortPrimaryRepo = withPort(PRIMARY_REPO)
export const ReactPending = withReact(PENDING)
export const PortPending = withPort(PENDING)
export const ReactCustom = withReact(CUSTOM)
export const PortCustom = withPort(CUSTOM)
export const ReactDisabled = withReact(DISABLED)
export const PortDisabled = withPort(DISABLED)

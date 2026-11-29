import type { Meta, StoryObj } from '@storybook/react'
import { type ReactNode, useRef, useState } from 'react'

import { useMountEffect } from '@/hooks/useMountEffect'
import { ModelPicker, PermissionPicker } from '@/minimalist/components/ModelPicker'
import { TerminalPanel } from '@/minimalist/components/TerminalPanel'
import { TextDialog } from '@/minimalist/components/TextDialog'
import { type ComposerSettings, modelCatalog } from '@/minimalist/lib/models'
import { MinimalistPortalContext } from '@/minimalist/lib/portal'
import { UiProvider } from '@/minimalist/lib/ui-state'
import '@/minimalist/styles.css'

import { ReactModelPicker, ReactPermissionPicker } from './ReactModelPicker.reference'
import { ReactTerminalPanel } from './ReactTerminalPanel.reference'
import { ReactTextDialog } from './ReactTextDialog.reference'

const meta = { title: 'Ports/BatchL07', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children, dark = false }: { children: ReactNode; dark?: boolean }) => {
	const [portal, setPortal] = useState<HTMLDivElement | null>(null)
	return (
		<div className={`minimalist-ui${dark ? ' dark' : ''}`} style={{ width: 640, height: 420, position: 'relative' }}>
			<MinimalistPortalContext.Provider value={portal}>
				<UiProvider>{children}</UiProvider>
			</MinimalistPortalContext.Provider>
			<div ref={setPortal} />
		</div>
	)
}

// Opens the menu the way a click does, once the pill is on the page (the port draws a tick later than React).
function OpenFirstPill({ children }: { children: ReactNode }) {
	const host = useRef<HTMLDivElement>(null)
	useMountEffect(() => {
		const timer = setInterval(() => {
			const pill = host.current?.querySelector<HTMLButtonElement>('button.pill')
			if (pill) {
				pill.click()
				clearInterval(timer)
			}
		}, 100)
		return () => clearInterval(timer)
	})
	return (
		<div ref={host} style={{ position: 'absolute', right: 24, bottom: 24, display: 'flex', gap: 4 }}>
			{children}
		</div>
	)
}

const Bar = ({ children }: { children: ReactNode }) => (
	<div style={{ position: 'absolute', right: 24, bottom: 24, display: 'flex', gap: 4 }}>{children}</div>
)

const claude: ComposerSettings = {
	agent: 'claude',
	model: 'opus',
	effort: 'high',
	fastMode: false,
	permissionsMode: 'auto',
}
const catalog = modelCatalog(null)
const usage = { hostName: 'Studio', limits: null }
const noop = () => {}

const dialogProps = {
	title: 'Rename task',
	initialValue: 'Fix the login redirect',
	submitLabel: 'Save name',
	onSave: () => new Promise<void>(() => {}),
	onClose: noop,
}
export const ReactTextDialogOpen: Story = {
	render: () => (
		<Frame>
			<ReactTextDialog {...dialogProps} />
		</Frame>
	),
}
export const PortTextDialogOpen: Story = {
	render: () => (
		<Frame>
			<TextDialog {...dialogProps} />
		</Frame>
	),
}
const multilineProps = {
	...dialogProps,
	title: 'Edit queued message',
	initialValue: 'Run the tests\nthen open the pull request',
	submitLabel: 'Save message',
	description: 'The agent reads it when its turn ends.',
	multiline: true,
}
export const ReactTextDialogMultiline: Story = {
	render: () => (
		<Frame>
			<ReactTextDialog {...multilineProps} />
		</Frame>
	),
}
export const PortTextDialogMultiline: Story = {
	render: () => (
		<Frame>
			<TextDialog {...multilineProps} />
		</Frame>
	),
}

const pickerProps = { settings: claude, onSettingsChange: noop, catalog, usage }
export const ReactModelPill: Story = {
	render: () => (
		<Frame>
			<Bar>
				<ReactModelPicker {...pickerProps} />
			</Bar>
		</Frame>
	),
}
export const PortModelPill: Story = {
	render: () => (
		<Frame>
			<Bar>
				<ModelPicker {...pickerProps} />
			</Bar>
		</Frame>
	),
}
export const ReactModelMenu: Story = {
	render: () => (
		<Frame>
			<OpenFirstPill>
				<ReactModelPicker {...pickerProps} />
			</OpenFirstPill>
		</Frame>
	),
}
export const PortModelMenu: Story = {
	render: () => (
		<Frame>
			<OpenFirstPill>
				<ModelPicker {...pickerProps} />
			</OpenFirstPill>
		</Frame>
	),
}
const codexProps = {
	...pickerProps,
	settings: { ...claude, agent: 'codelayer', model: 'gpt-5.4', effort: 'medium', fastMode: true, permissionsMode: 'bypass' } satisfies ComposerSettings,
	onHandoff: noop,
	handoffBlocked: 'Connect the host to hand off.',
}
export const ReactModelMenuCodex: Story = {
	render: () => (
		<Frame>
			<OpenFirstPill>
				<ReactModelPicker {...codexProps} />
			</OpenFirstPill>
		</Frame>
	),
}
export const PortModelMenuCodex: Story = {
	render: () => (
		<Frame>
			<OpenFirstPill>
				<ModelPicker {...codexProps} />
			</OpenFirstPill>
		</Frame>
	),
}

const permissionProps = { settings: claude, onSettingsChange: noop, autoMode: false }
export const ReactPermissionPill: Story = {
	render: () => (
		<Frame>
			<Bar>
				<ReactPermissionPicker {...permissionProps} />
			</Bar>
		</Frame>
	),
}
export const PortPermissionPill: Story = {
	render: () => (
		<Frame>
			<Bar>
				<PermissionPicker {...permissionProps} />
			</Bar>
		</Frame>
	),
}
export const ReactPermissionMenu: Story = {
	render: () => (
		<Frame>
			<OpenFirstPill>
				<ReactPermissionPicker {...permissionProps} />
			</OpenFirstPill>
		</Frame>
	),
}
export const PortPermissionMenu: Story = {
	render: () => (
		<Frame>
			<OpenFirstPill>
				<PermissionPicker {...permissionProps} />
			</OpenFirstPill>
		</Frame>
	),
}
export const ReactPermissionBypass: Story = {
	render: () => (
		<Frame>
			<Bar>
				<ReactPermissionPicker {...permissionProps} settings={{ ...claude, permissionsMode: 'bypass' }} />
			</Bar>
		</Frame>
	),
}
export const PortPermissionBypass: Story = {
	render: () => (
		<Frame>
			<Bar>
				<PermissionPicker {...permissionProps} settings={{ ...claude, permissionsMode: 'bypass' }} />
			</Bar>
		</Frame>
	),
}

const terminalProps = { storageKey: 'pair-terminal', directory: '/Users/me/code/app', onClose: noop }
const TerminalFrame = ({ children, dark = false }: { children: ReactNode; dark?: boolean }) => (
	<Frame dark={dark}>
		<div style={{ display: 'flex', flexDirection: 'column', height: '100%', justifyContent: 'flex-end' }}>
			{children}
		</div>
	</Frame>
)
export const ReactTerminal: Story = {
	render: () => (
		<TerminalFrame>
			<ReactTerminalPanel {...terminalProps} />
		</TerminalFrame>
	),
}
export const PortTerminal: Story = {
	render: () => (
		<TerminalFrame>
			<TerminalPanel {...terminalProps} />
		</TerminalFrame>
	),
}

import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import type { WorkspaceSpec } from '@humanlayer/schemas/effect/workspace'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { Meta, StoryObj } from '@storybook/react'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'
import { useHotkeyHelpStore } from '@/hooks/stores/hotkeyHelpStore'
import { HOTKEYS_PLAYGROUND_COLLAPSED_KEY } from '@/lib/preferences'

import { DebugInfoModal } from '../DebugInfoModal'
import { DebugInfoModal as DebugInfoModalPort } from '../DebugInfoModal.ui'
import { HotkeyHelpModal } from '../HotkeyHelpModal'
import { HotkeyHelpModal as HotkeyHelpModalPort } from '../HotkeyHelpModal.ui'
import { PhaseTipModal } from '../PhaseTipModal'
import { PhaseTipModal as PhaseTipModalPort } from '../PhaseTipModal.ui'
import { RepositoryDirectoryDialog } from '../RepositoryDirectoryDialog'
import { RepositoryDirectoryDialog as RepositoryDirectoryDialogPort } from '../RepositoryDirectoryDialog.ui'

const meta = { title: 'Ports/Modals', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

// The dialogs below read the hotkey scopes of the nearest provider: the Island's tree reads them from the bridge, so the provider's context is published over the preview's.
function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

const Scoped = ({ children }: { children: React.ReactNode }) => (
	<HotkeysProvider initiallyActiveScopes={['*', '.']}>
		<PublishScopes />
		{children}
	</HotkeysProvider>
)

const singleRepository: WorkspaceSpec = {
	specVersion: 1,
	directory: '~/creator/humanlayer',
	workspaceBaseDirectory: '~/.humanlayer/workspaces/task',
	setupBlocksFirstSession: false,
	repos: [
		{
			localPath: '.',
			targetPath: '~/.humanlayer/workspaces/task/humanlayer',
			branch: 'task',
			sourceRef: 'origin/main',
			copyGlobs: [],
			primary: true,
		},
	],
}

const multipleRepositories: WorkspaceSpec = {
	specVersion: 1,
	directory: '~/creator/team-a/syncopate',
	workspaceBaseDirectory: '~/.humanlayer/workspaces/shared-task',
	setupBlocksFirstSession: true,
	repos: [
		{
			localPath: '.',
			targetPath: '~/.humanlayer/workspaces/shared-task/syncopate',
			branch: 'shared-task',
			sourceRef: 'origin/main',
			copyGlobs: [],
			primary: true,
		},
		{
			localPath: '../../team-b/fold',
			targetPath: '~/.humanlayer/workspaces/shared-task/fold',
			branch: 'shared-task',
			sourceRef: 'origin/main',
			copyGlobs: [],
			primary: false,
		},
	],
}

function PhaseTipReact({ phase }: { phase: string }) {
	return (
		<Scoped>
			<PhaseTipModal
				open
				onOpenChange={noop}
				phase={phase}
				onClose={noop}
				onDontShowPhase={noop}
				onNeverShowTips={noop}
			/>
		</Scoped>
	)
}

function PhaseTipPort({ phase }: { phase: string }) {
	return (
		<Scoped>
			<Island component={PhaseTipModalPort} props={{ open: true, phase }} onEmit={noop} />
		</Scoped>
	)
}

// The dialog's open state and the playground's collapsed preference are the app's stores: set before the first render.
function prepareHelp(collapsed: boolean) {
	window.localStorage.setItem(HOTKEYS_PLAYGROUND_COLLAPSED_KEY, JSON.stringify(collapsed))
	useHotkeyHelpStore.setState({ isOpen: true })
}

function HelpReact({ collapsed }: { collapsed: boolean }) {
	prepareHelp(collapsed)
	return (
		<Scoped>
			<HotkeyHelpModal />
		</Scoped>
	)
}

function HelpPort({ collapsed }: { collapsed: boolean }) {
	prepareHelp(collapsed)
	return (
		<Scoped>
			<Island component={HotkeyHelpModalPort} props={{}} />
		</Scoped>
	)
}

interface RepositoryDemo {
	readonly workspaceSpec: WorkspaceSpec
	readonly isColocated: boolean
	readonly initialDirectory: string
}

function RepositoryReact({ workspaceSpec, isColocated, initialDirectory }: RepositoryDemo) {
	return (
		<Scoped>
			<RepositoryDirectoryDialog
				open
				workspaceSpec={workspaceSpec}
				hostId="host-1"
				hostName="dev-box"
				isColocated={isColocated}
				initialDirectory={initialDirectory}
				onContinue={noop}
				onCancel={noop}
			/>
		</Scoped>
	)
}

function RepositoryPort({ workspaceSpec, isColocated, initialDirectory }: RepositoryDemo) {
	return (
		<Scoped>
			<Island
				component={RepositoryDirectoryDialogPort}
				props={{ open: true, workspaceSpec, hostId: 'host-1', hostName: 'dev-box', isColocated, initialDirectory }}
				onEmit={noop}
			/>
		</Scoped>
	)
}

const singleRemote: RepositoryDemo = {
	workspaceSpec: singleRepository,
	isColocated: false,
	initialDirectory: '~/projects/humanlayer',
}
const multipleRemoteEmpty: RepositoryDemo = {
	workspaceSpec: multipleRepositories,
	isColocated: false,
	initialDirectory: '',
}
const multipleRemote: RepositoryDemo = {
	workspaceSpec: multipleRepositories,
	isColocated: false,
	initialDirectory: '~/projects',
}
const singleColocatedEmpty: RepositoryDemo = {
	workspaceSpec: singleRepository,
	isColocated: true,
	initialDirectory: '',
}

export const ReactPhaseTipResearch: Story = { render: () => <PhaseTipReact phase="research" /> }
export const PortPhaseTipResearch: Story = { render: () => <PhaseTipPort phase="research" /> }
export const ReactPhaseTipResearchQuestions: Story = { render: () => <PhaseTipReact phase="research-questions" /> }
export const PortPhaseTipResearchQuestions: Story = { render: () => <PhaseTipPort phase="research-questions" /> }
export const ReactPhaseTipNoTip: Story = { render: () => <PhaseTipReact phase="unknown-phase" /> }
export const PortPhaseTipNoTip: Story = { render: () => <PhaseTipPort phase="unknown-phase" /> }

export const ReactHelpExpanded: Story = { render: () => <HelpReact collapsed={false} /> }
export const PortHelpExpanded: Story = { render: () => <HelpPort collapsed={false} /> }
export const ReactHelpCollapsed: Story = { render: () => <HelpReact collapsed /> }
export const PortHelpCollapsed: Story = { render: () => <HelpPort collapsed /> }

export const ReactRepositorySingleRemote: Story = { render: () => <RepositoryReact {...singleRemote} /> }
export const PortRepositorySingleRemote: Story = { render: () => <RepositoryPort {...singleRemote} /> }
export const ReactRepositoryMultipleRemoteEmpty: Story = {
	render: () => <RepositoryReact {...multipleRemoteEmpty} />,
}
export const PortRepositoryMultipleRemoteEmpty: Story = { render: () => <RepositoryPort {...multipleRemoteEmpty} /> }
export const ReactRepositoryMultipleRemote: Story = { render: () => <RepositoryReact {...multipleRemote} /> }
export const PortRepositoryMultipleRemote: Story = { render: () => <RepositoryPort {...multipleRemote} /> }
export const ReactRepositorySingleColocatedEmpty: Story = {
	render: () => <RepositoryReact {...singleColocatedEmpty} />,
}
export const PortRepositorySingleColocatedEmpty: Story = {
	render: () => <RepositoryPort {...singleColocatedEmpty} />,
}

export const ReactDebugInfo: Story = {
	render: () => (
		<div className="flex justify-end gap-2 p-4">
			<DebugInfoModal />
		</div>
	),
}
export const PortDebugInfo: Story = {
	render: () => (
		<div className="flex justify-end gap-2 p-4">
			<Island component={DebugInfoModalPort} props={{}} />
		</div>
	),
}

import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'
import { useCodingAgentSetupStore } from '@/hooks/stores/codingAgentSetupStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { CODING_AGENT_SETUP_VARIANTS } from '@/lib/coding-agent-setup'

import { CodingAgentSetupDialog } from '../CodingAgentSetupDialog'
import { CodingAgentSetupDialog as CodingAgentSetupDialogPort } from '../CodingAgentSetupDialog.ui'

const meta = { title: 'Ports/CodingAgentSetupDialog', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

// The dialog reads the hotkey scopes of the nearest provider: the Island's tree reads them from the bridge, so the provider's context is published over the preview's.
function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

const Scoped = ({ children }: { children: ReactNode }) => (
	<HotkeysProvider initiallyActiveScopes={['*', '.']}>
		<PublishScopes />
		{children}
	</HotkeysProvider>
)

interface Variant {
	readonly variant: keyof typeof CODING_AGENT_SETUP_VARIANTS
	readonly isColocated: boolean
	readonly launchGuard: boolean
}

// The dialog's open state and its target are the app's store: set before the first render.
function prepare({ variant, isColocated, launchGuard }: Variant) {
	useSettingsStore.setState({ claudeInAppSignInEnabled: false, codexInAppSignInEnabled: false })
	useCodingAgentSetupStore.setState({
		isOpen: true,
		target: {
			variant: CODING_AGENT_SETUP_VARIANTS[variant],
			host: { id: 'host-1', name: 'dev-box', isColocated },
		},
		onContinue: launchGuard ? noop : undefined,
		onCancel: undefined,
	})
}

const withReact = (variant: Variant): Story => ({
	render: () => {
		prepare(variant)
		return (
			<Scoped>
				<CodingAgentSetupDialog />
			</Scoped>
		)
	},
})

const withPort = (variant: Variant): Story => ({
	render: () => {
		prepare(variant)
		return (
			<Scoped>
				<Island component={CodingAgentSetupDialogPort} props={{}} />
			</Scoped>
		)
	},
})

const grokGuard: Variant = { variant: 'fold:xai', isColocated: false, launchGuard: true }
const codexLocal: Variant = { variant: 'codelayer:codex', isColocated: true, launchGuard: false }

export const ReactGrokGuard = withReact(grokGuard)
export const PortGrokGuard = withPort(grokGuard)

export const ReactCodexLocal = withReact(codexLocal)
export const PortCodexLocal = withPort(codexLocal)

import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useAuth } from '@workos-inc/authkit-react'
import { type ReactNode, useState } from 'react'

import { SyncContext, SyncInternalContext } from '@/components/providers/SyncContext'
import { SyncBridge, SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { useDiagnosticStore } from '@/hooks/stores/diagnosticStore'
import type { AvailableUpdate } from '@/hooks/use-update'
import { tracker } from '@/services/tracker'

import { Footer as FooterUi } from '../Footer.ui'
import { ReactFooter } from './ReactFooter.reference'

const meta = { title: 'Ports/Footer', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const UPDATE: AvailableUpdate = {
	version: '9.9.9',
	body: 'Release notes',
	currentVersion: '1.0.0',
	urgency: 'normal',
	rawJson: {},
	changelogUrl: null,
}

interface Variant {
	readonly update: AvailableUpdate | null
	readonly isDownloading: boolean
	readonly trace: boolean
}

const staged = () => ({
	// The footer reads no collection: an empty sync context is enough for `useIsSyncing`.
	sync: {},
	internal: { tracker, modes: {}, syncAuthReady: true, confirmTx: {} },
})

function ReactFrame({ children }: { children: ReactNode }) {
	const [{ sync, internal }] = useState(staged)
	return (
		// SAFETY: a story: the footer reads only the tracker and the (empty) collections staged above.
		<SyncContext.Provider value={sync as never}>
			{/* SAFETY: as above. */}
			<SyncInternalContext.Provider value={internal as never}>{children}</SyncInternalContext.Provider>
		</SyncContext.Provider>
	)
}

function PortFrame({ children }: { children: ReactNode }) {
	const [{ sync, internal }] = useState(staged)
	// The preview's publisher stages the real contexts again whenever auth changes: this renders after it, for the same change, and stages the story's.
	useAuth()
	// SAFETY: a story: the footer reads only the tracker and the (empty) collections staged above.
	stageBridge(SyncBridge, sync as never)
	// SAFETY: as above.
	stageBridge(SyncInternalBridge, internal as never)
	return children
}

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="w-[960px] border border-border/60 bg-background">{children}</div>
)

const react = (variant: Variant): Story => ({
	render: () => {
		useDiagnosticStore.setState({ artifactSidePanelTraceEnabled: variant.trace })
		return (
			<ReactFrame>
				<Frame>
					<ReactFooter update={variant.update} isDownloading={variant.isDownloading} onOpenUpdateModal={noop} />
				</Frame>
			</ReactFrame>
		)
	},
})

const port = (variant: Variant): Story => ({
	render: () => {
		useDiagnosticStore.setState({ artifactSidePanelTraceEnabled: variant.trace })
		return (
			<PortFrame>
				<Frame>
					<Island
						component={FooterUi}
						props={{ update: variant.update, isDownloading: variant.isDownloading }}
					/>
				</Frame>
			</PortFrame>
		)
	},
})

const DEFAULT: Variant = { update: null, isDownloading: false, trace: false }

export const ReactDefault = react(DEFAULT)
export const PortDefault = port(DEFAULT)

export const ReactUpdateAvailable = react({ ...DEFAULT, update: UPDATE })
export const PortUpdateAvailable = port({ ...DEFAULT, update: UPDATE })

export const ReactUpdateDownloading = react({ ...DEFAULT, update: UPDATE, isDownloading: true })
export const PortUpdateDownloading = port({ ...DEFAULT, update: UPDATE, isDownloading: true })

export const ReactTraceEnabled = react({ ...DEFAULT, trace: true })
export const PortTraceEnabled = port({ ...DEFAULT, trace: true })

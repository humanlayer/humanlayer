import { Island } from '@humanlayer/ui/effect-ui/Island'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { type ReactNode, useState } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'
import { SyncBridge } from '@/effect-ui/bridge-keys'

import { ArtifactViewerSurface } from '../ArtifactViewerSurface'
import { ArtifactViewerSurfaceDemo, type SurfaceScenario, surfaceFixture } from './artifact-viewer-surface.pair.ui'

const meta = { title: 'Ports/ArtifactViewerSurface', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

// The surface reads the sync context for HTML artifacts; none of these files is HTML, so it stays empty.
function Frame({ children }: { children: ReactNode }) {
	const [sync] = useState(() => ({}))
	// SAFETY: a story: nothing here reads a collection.
	stageBridge(SyncBridge, sync as never)
	return (
		// SAFETY: as above.
		<SyncContext.Provider value={sync as never}>
			<div className="flex h-[420px] w-[560px] flex-col border">{children}</div>
		</SyncContext.Provider>
	)
}

const react = (scenario: SurfaceScenario): Story => ({
	render: () => (
		<Frame>
			<ArtifactViewerSurface
				{...surfaceFixture(scenario)}
				displayMode="sidebar"
				onSearchToggleRequest={noop}
				mode={
					scenario === 'legacy-readonly'
						? { kind: 'legacy', reviewHotkeys: false, canSwitchVersion: true, commentDeliveryOwner: 'none' }
						: undefined
				}
				actionsMenu={<span className="text-xs">Actions</span>}
			>
				<p className="text-xs">Search bar</p>
			</ArtifactViewerSurface>
		</Frame>
	),
})
const port = (scenario: SurfaceScenario): Story => ({
	render: () => (
		<Frame>
			<Island component={ArtifactViewerSurfaceDemo} props={{ scenario }} />
		</Frame>
	),
})

export const ReactReviewReadonly = react('review-readonly')
export const PortReviewReadonly = port('review-readonly')

export const ReactJson = react('json')
export const PortJson = port('json')

export const ReactText = react('text')
export const PortText = port('text')

export const ReactLegacyReadonly = react('legacy-readonly')
export const PortLegacyReadonly = port('legacy-readonly')

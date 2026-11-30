import { HotkeysProvider, useHotkeysScopeContext } from '@humanlayer/react-hotkeys-hook'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Publish } from '@humanlayer/ui/effect-ui/PublishBridge'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'

import { HotkeyScopesBridge } from '@/effect-ui/bridge-keys'

import { ArtifactViewerV2 } from '../ArtifactViewerV2'
import {
	ArtifactViewerV2Demo,
	reviewOf,
	VIEWER_PAIR_ARTIFACT,
	VIEWER_PAIR_MARKDOWN,
	type ViewerPairVariant,
} from './artifact-viewer-v2.pair.ui'

const meta = { title: 'Ports/ArtifactViewerV2', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

// The viewer's hotkeys read the scopes of the nearest provider: the Island's tree reads them from the bridge.
function PublishScopes() {
	return <Publish bridge={HotkeyScopesBridge} value={useHotkeysScopeContext()} />
}

const Scoped = ({ children }: { children: ReactNode }) => (
	<HotkeysProvider initiallyActiveScopes={['*', '.']}>
		<PublishScopes />
		<div style={{ width: 880, height: 520, display: 'flex', flexDirection: 'column' }}>{children}</div>
	</HotkeysProvider>
)

const ReactViewer = ({ variant }: { variant: ViewerPairVariant }) => (
	<ArtifactViewerV2
		artifactId={VIEWER_PAIR_ARTIFACT}
		review={reviewOf(variant)}
		content={VIEWER_PAIR_MARKDOWN}
		fileName="plan.md"
		displayMode={variant === 'fullscreen' ? 'fullscreen' : 'sidebar'}
		viewMode={variant === 'raw' || variant === 'diff' ? variant : 'rendered'}
		onViewModeChange={noop}
		onSearchToggleRequest={noop}
	/>
)

// The React viewer reads its route's params and search, so it draws inside a matched route of a router of its own.
const ReactViewerInRoute = ({ variant }: { variant: ViewerPairVariant }) => {
	const [router] = useState(() =>
		createRouter({
			routeTree: createRootRoute({ component: () => <ReactViewer variant={variant} /> }),
			history: createMemoryHistory({ initialEntries: ['/'] }),
		}),
	)
	return <RouterProvider router={router} />
}

const withReact = (variant: ViewerPairVariant): Story => ({
	render: () => (
		<Scoped>
			<ReactViewerInRoute variant={variant} />
		</Scoped>
	),
})

const withPort = (variant: ViewerPairVariant): Story => ({
	render: () => (
		<Scoped>
			<Island component={ArtifactViewerV2Demo} props={{ variant }} />
		</Scoped>
	),
})

export const ReactRendered = withReact('rendered')
export const PortRendered = withPort('rendered')
export const ReactRaw = withReact('raw')
export const PortRaw = withPort('raw')
export const ReactDiff = withReact('diff')
export const PortDiff = withPort('diff')
export const ReactReviewed = withReact('reviewed')
export const PortReviewed = withPort('reviewed')
export const ReactFullscreen = withReact('fullscreen')
export const PortFullscreen = withPort('fullscreen')

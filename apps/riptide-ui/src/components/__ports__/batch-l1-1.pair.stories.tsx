import { Button } from '@humanlayer/ui/components/button'
import { DropdownMenuItem } from '@humanlayer/ui/components/dropdown-menu'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useArtifactListFocusStore } from '@/hooks/stores/artifactListFocusStore'
import { useFocusStore } from '@/hooks/stores/focusStore'

import { ArtifactActionTray } from '../ArtifactActionTray'
import type { ArtifactActionDescriptor } from '../ArtifactActionTray.types'
import { ArtifactsListPure } from '../ArtifactsListPure'
import { CodelayerDefaultsDisclosure } from '../CodelayerDefaultsDisclosure'
import { CodelayerDefaultsDisclosure as CodelayerDefaultsDisclosureUi } from '../CodelayerDefaultsDisclosure.ui'
import {
	FIXTURE_EMPTY_ARTIFACTS,
	FIXTURE_MIXED_ARTIFACTS,
	FIXTURE_SINGLE_CATEGORY_ARTIFACTS,
} from '../storybook/artifact-list-fixtures'
import { ArtifactActionTrayDemo, ArtifactsListDemo, COMMENT_COUNTS } from './batch-l1-1.pair.ui'

const meta = { title: 'Ports/BatchL11', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const Frame = ({ children }: { children: React.ReactNode }) => (
	<div className="w-72 h-96 border rounded p-2 bg-background font-mono">{children}</div>
)

function ReactList({ scenario }: { scenario: 'mixed' | 'grouped' | 'flat' | 'empty' | 'footer' | 'menu' | 'focus' }) {
	const [grouped, setGrouped] = useState(scenario === 'grouped')
	if (scenario === 'focus') {
		useFocusStore.setState({ focusedArea: FOCUSED_AREAS.RIGHT_PANE })
		useArtifactListFocusStore.setState({ focusedArtifactId: 'a3', focusedArtifactIndex: 3 })
	}
	return (
		<Frame>
			<ArtifactsListPure
				artifacts={
					scenario === 'empty'
						? FIXTURE_EMPTY_ARTIFACTS
						: scenario === 'flat'
							? FIXTURE_SINGLE_CATEGORY_ARTIFACTS
							: FIXTURE_MIXED_ARTIFACTS
				}
				commentCounts={COMMENT_COUNTS}
				onArtifactClick={noop}
				segmentByReadWriteEdit={scenario !== 'flat'}
				groupByFrontmatterType={grouped}
				onGroupByFrontmatterTypeChange={scenario === 'grouped' ? setGrouped : undefined}
				footerActions={
					scenario === 'footer' ? (
						<Button variant="ghost" size="sm" className="text-xs">
							Add artifact
						</Button>
					) : undefined
				}
				attachMenu={
					scenario === 'menu'
						? (_artifact, button) => (
								<div className="border border-dashed border-[var(--terminal-accent)]">{button}</div>
							)
						: undefined
				}
				focusCursor={scenario === 'focus' ? 'artifact-list' : undefined}
			/>
		</Frame>
	)
}

function PortList({ scenario }: { scenario: 'mixed' | 'grouped' | 'flat' | 'empty' | 'footer' | 'menu' | 'focus' }) {
	if (scenario === 'focus') {
		useFocusStore.setState({ focusedArea: FOCUSED_AREAS.RIGHT_PANE })
		useArtifactListFocusStore.setState({ focusedArtifactId: 'a3', focusedArtifactIndex: 3 })
	}
	return (
		<Frame>
			<Island component={ArtifactsListDemo} props={{ scenario }} />
		</Frame>
	)
}

export const ReactListMixed: Story = { render: () => <ReactList scenario="mixed" /> }
export const PortListMixed: Story = { render: () => <PortList scenario="mixed" /> }
export const ReactListGrouped: Story = { render: () => <ReactList scenario="grouped" /> }
export const PortListGrouped: Story = { render: () => <PortList scenario="grouped" /> }
export const ReactListFlat: Story = { render: () => <ReactList scenario="flat" /> }
export const PortListFlat: Story = { render: () => <PortList scenario="flat" /> }
export const ReactListEmpty: Story = { render: () => <ReactList scenario="empty" /> }
export const PortListEmpty: Story = { render: () => <PortList scenario="empty" /> }
export const ReactListFooter: Story = { render: () => <ReactList scenario="footer" /> }
export const PortListFooter: Story = { render: () => <PortList scenario="footer" /> }
export const ReactListMenu: Story = { render: () => <ReactList scenario="menu" /> }
export const PortListMenu: Story = { render: () => <PortList scenario="menu" /> }
export const ReactListFocus: Story = { render: () => <ReactList scenario="focus" /> }
export const PortListFocus: Story = { render: () => <PortList scenario="focus" /> }

// The port is not adapted (the React file takes children), so the stories draw it through an Island.
const clickDefaults = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
	for (let attempt = 0; attempt < 100; attempt += 1) {
		const button = Array.from(canvasElement.querySelectorAll('button')).find((candidate) =>
			candidate.textContent?.startsWith('Defaults'),
		)
		if (button !== undefined) {
			button.click()
			return
		}
		await new Promise((resolve) => setTimeout(resolve, 20))
	}
}

export const ReactDefaultsClosed: Story = {
	render: () => (
		<div className="w-[520px]">
			<CodelayerDefaultsDisclosure />
		</div>
	),
}
export const PortDefaultsClosed: Story = {
	render: () => (
		<div className="w-[520px]">
			<Island component={CodelayerDefaultsDisclosureUi} props={{}} />
		</div>
	),
}
export const ReactDefaultsOpen: Story = { ...ReactDefaultsClosed, play: clickDefaults }
export const PortDefaultsOpen: Story = { ...PortDefaultsClosed, play: clickDefaults }

const trayActions: ArtifactActionDescriptor[] = [
	{
		key: 'view-mode',
		placement: 'leading',
		inline: (
			<Button variant="ghost" size="sm">
				View mode
			</Button>
		),
		overflow: <DropdownMenuItem>View mode</DropdownMenuItem>,
	},
	{
		key: 'search',
		placement: 'trailing',
		inline: (
			<Button variant="ghost" size="sm">
				Search
			</Button>
		),
		overflow: <DropdownMenuItem>Search in artifact</DropdownMenuItem>,
	},
	{
		key: 'copy',
		placement: 'trailing',
		inline: (
			<Button variant="ghost" size="sm">
				Copy
			</Button>
		),
		overflow: <DropdownMenuItem>Copy content</DropdownMenuItem>,
	},
	{
		key: 'comments',
		placement: 'trailing',
		inline: (
			<Button variant="ghost" size="sm">
				Comments
			</Button>
		),
		overflow: <DropdownMenuItem>Comments</DropdownMenuItem>,
	},
]

const OVERFLOW_ORDER = ['view-mode', 'artifact-actions', 'viewer-version', 'copy', 'comments', 'search'] as const

function ReactTray({ width, withOptionalLeading }: { width: number; withOptionalLeading: boolean }) {
	return (
		<div className="flex h-12 items-center border px-2" style={{ width }}>
			<ArtifactActionTray
				actions={trayActions}
				overflowOrder={OVERFLOW_ORDER}
				optionalLeading={withOptionalLeading ? <span className="truncate text-xs">artifact-name.md</span> : undefined}
				fixedAction={
					<Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Exit">
						×
					</Button>
				}
				size="default"
			/>
		</div>
	)
}

function PortTray({ width, withOptionalLeading }: { width: number; withOptionalLeading: boolean }) {
	return (
		<div className="flex h-12 items-center border px-2" style={{ width }}>
			<Island component={ArtifactActionTrayDemo} props={{ withOptionalLeading }} />
		</div>
	)
}

export const ReactTrayWide: Story = { render: () => <ReactTray width={640} withOptionalLeading /> }
export const PortTrayWide: Story = { render: () => <PortTray width={640} withOptionalLeading /> }
export const ReactTrayNarrow: Story = { render: () => <ReactTray width={300} withOptionalLeading /> }
export const PortTrayNarrow: Story = { render: () => <PortTray width={300} withOptionalLeading /> }

import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'

import type { ArtifactVersionDiffView } from '../useArtifactVersions'
import { ArtifactVersionSelectors } from '../ArtifactVersionSelectors'
import { ReadonlyArtifactViewerV2 } from '../ReadonlyArtifactViewerV2'
import { ArtifactBulkDelivery } from '../delivery/ArtifactBulkDelivery'
import { ArtifactCommentComposer } from '../comments/ArtifactCommentComposer'
import { ArtifactCommentDocumentLayer } from '../comments/ArtifactCommentDocumentLayer'
import { ReactArtifactVersionSelectors } from './ReactArtifactVersionSelectors.reference'
import {
	ArtifactBulkDeliveryDemo,
	ArtifactCommentComposerDemo,
	ArtifactCommentDocumentLayerDemo,
	ReadonlyArtifactViewerV2Demo,
	VIEWER_MARKDOWN,
	bulkFixture,
	composerFixture,
	type BulkScenario,
} from './batch-l5-2.pair.ui'

const meta = { title: 'Ports/BatchL52', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const NOW = Date.UTC(2026, 0, 15, 12, 0, 0)

const versionModel = (overrides: Partial<ArtifactVersionDiffView> = {}): ArtifactVersionDiffView => ({
	options: [
		{ id: 'latest', label: 'Version 3', createdAt: NOW, createdBy: 'Current artifact', addedLines: 18, removedLines: 3 },
		{ id: 'v2', label: 'Version 2', createdAt: NOW - 86_400_000, createdBy: 'Ada Lovelace', addedLines: 6, removedLines: 1 },
		{ id: 'v1', label: 'Version 1', createdAt: NOW - 172_800_000, createdBy: 'Grace Hopper', addedLines: 12, removedLines: 4 },
	],
	sourceId: 'v2',
	destinationId: 'latest',
	onSourceChange: noop,
	onDestinationChange: noop,
	sourceLabel: 'Version 2',
	destinationLabel: 'Version 3',
	sourceText: 'one\ntwo\nthree\n',
	destinationText: 'one\n2\nthree\nfour\n',
	isLoading: false,
	error: null,
	retry: noop,
	...overrides,
})

const VersionFrame = ({ children }: { children: React.ReactNode }) => (
	<div className="@container flex h-80 w-[640px] items-start px-3 py-2">{children}</div>
)

export const ReactVersionSelectors: Story = {
	render: () => (
		<VersionFrame>
			<ReactArtifactVersionSelectors model={versionModel()} />
		</VersionFrame>
	),
}
export const PortVersionSelectors: Story = {
	render: () => (
		<VersionFrame>
			<ArtifactVersionSelectors model={versionModel()} />
		</VersionFrame>
	),
}
export const ReactVersionSelectorsCounts: Story = {
	render: () => (
		<VersionFrame>
			<ReactArtifactVersionSelectors model={versionModel()} showLineCounts />
		</VersionFrame>
	),
}
export const PortVersionSelectorsCounts: Story = {
	render: () => (
		<VersionFrame>
			<ArtifactVersionSelectors model={versionModel()} showLineCounts />
		</VersionFrame>
	),
}
export const ReactVersionSelectorsNarrow: Story = {
	render: () => (
		<div className="@container flex h-80 w-[300px] items-start px-3 py-2">
			<ReactArtifactVersionSelectors model={versionModel({ sourceId: null, sourceLabel: null })} />
		</div>
	),
}
export const PortVersionSelectorsNarrow: Story = {
	render: () => (
		<div className="@container flex h-80 w-[300px] items-start px-3 py-2">
			<ArtifactVersionSelectors model={versionModel({ sourceId: null, sourceLabel: null })} />
		</div>
	),
}

const bulkModel = (scenario: BulkScenario) => {
	const fixture = bulkFixture(scenario)
	return {
		capability: fixture.capability,
		mode: 'send-and-resolve' as const,
		count: fixture.count,
		pending: fixture.pending,
		error: fixture.error,
		setMode: noop,
		execute: noop,
		copy: noop,
		resolveSentComments: fixture.hasRecovery ? noop : null,
	}
}

const BulkFrame = ({ children }: { children: React.ReactNode }) => <div className="h-56 w-72 p-2">{children}</div>

export const ReactBulkSend: Story = {
	render: () => (
		<BulkFrame>
			<ArtifactBulkDelivery model={bulkModel('send')} />
		</BulkFrame>
	),
}
export const PortBulkSend: Story = {
	render: () => (
		<BulkFrame>
			<Island component={ArtifactBulkDeliveryDemo} props={{ scenario: 'send' }} />
		</BulkFrame>
	),
}
export const ReactBulkCopy: Story = {
	render: () => (
		<BulkFrame>
			<ArtifactBulkDelivery model={bulkModel('copy')} />
		</BulkFrame>
	),
}
export const PortBulkCopy: Story = {
	render: () => (
		<BulkFrame>
			<Island component={ArtifactBulkDeliveryDemo} props={{ scenario: 'copy' }} />
		</BulkFrame>
	),
}
export const ReactBulkRecovery: Story = {
	render: () => (
		<BulkFrame>
			<ArtifactBulkDelivery model={bulkModel('recovery')} />
		</BulkFrame>
	),
}
export const PortBulkRecovery: Story = {
	render: () => (
		<BulkFrame>
			<Island component={ArtifactBulkDeliveryDemo} props={{ scenario: 'recovery' }} />
		</BulkFrame>
	),
}
export const ReactBulkPending: Story = {
	render: () => (
		<BulkFrame>
			<ArtifactBulkDelivery model={bulkModel('pending')} primaryLabel="Send Comments" />
		</BulkFrame>
	),
}
export const PortBulkPending: Story = {
	render: () => (
		<BulkFrame>
			<Island component={ArtifactBulkDeliveryDemo} props={{ scenario: 'pending' }} />
		</BulkFrame>
	),
}

export const ReactCommentComposer: Story = {
	render: () => (
		<div className="h-96 w-[640px]">
			<ArtifactCommentComposer
				artifactId="artifact-pair"
				composer={composerFixture()}
				submitComment={() => Promise.resolve(true)}
				closeComposer={noop}
				dismissTarget={noop}
				submitVerdict={noop}
				currentUserDisplayName="Ada Lovelace"
				currentUserAvatarUrl={undefined}
			/>
		</div>
	),
}
export const PortCommentComposer: Story = {
	render: () => (
		<div className="h-96 w-[640px]">
			<Island component={ArtifactCommentComposerDemo} props={{}} />
		</div>
	),
}

export const ReactCommentDocumentLayer: Story = {
	render: () => (
		<div className="relative h-40 w-96">
			<ArtifactCommentDocumentLayer
				editor={null}
				blocks={[]}
				threads={[]}
				highlights={[]}
				activateThread={noop}
				hoverThread={noop}
				requestCompose={noop}
			>
				<p className="p-4 text-sm">Document body</p>
			</ArtifactCommentDocumentLayer>
		</div>
	),
}
export const PortCommentDocumentLayer: Story = {
	render: () => (
		<div className="relative h-40 w-96">
			<Island component={ArtifactCommentDocumentLayerDemo} props={{}} />
		</div>
	),
}

const ViewerFrame = ({ children }: { children: React.ReactNode }) => (
	<div className="flex h-[420px] w-[560px] flex-col border">{children}</div>
)

export const ReactReadonlyViewer: Story = {
	render: () => (
		<ViewerFrame>
			<ReadonlyArtifactViewerV2
				content={VIEWER_MARKDOWN}
				fileName="notes.md"
				displayMode="sidebar"
				viewMode="rendered"
				onViewModeChange={noop}
				onSearchToggleRequest={noop}
				actionsMenu={<span className="text-xs">Actions</span>}
			>
				<p className="text-xs">Search bar</p>
			</ReadonlyArtifactViewerV2>
		</ViewerFrame>
	),
}
export const PortReadonlyViewer: Story = {
	render: () => (
		<ViewerFrame>
			<Island
				component={ReadonlyArtifactViewerV2Demo}
				props={{ viewMode: 'rendered', displayMode: 'sidebar', hideHeader: false, withSlots: true }}
			/>
		</ViewerFrame>
	),
}
export const ReactReadonlyViewerRaw: Story = {
	render: () => (
		<ViewerFrame>
			<ReadonlyArtifactViewerV2
				content={VIEWER_MARKDOWN}
				fileName="notes.md"
				displayMode="fullscreen"
				viewMode="raw"
				onViewModeChange={noop}
				hideHeader
			/>
		</ViewerFrame>
	),
}
export const PortReadonlyViewerRaw: Story = {
	render: () => (
		<ViewerFrame>
			<Island
				component={ReadonlyArtifactViewerV2Demo}
				props={{ viewMode: 'raw', displayMode: 'fullscreen', hideHeader: true, withSlots: false }}
			/>
		</ViewerFrame>
	),
}

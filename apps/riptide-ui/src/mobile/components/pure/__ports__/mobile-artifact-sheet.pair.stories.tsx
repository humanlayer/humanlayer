import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'

import { MobileArtifactSheet } from '../MobileArtifactSheet'
import { type MobileArtifactSheetCaseName, mobileArtifactSheetCase } from './mobile-artifact-sheet.pair.config'
import { MobileArtifactSheetPairDemo } from './mobile-artifact-sheet.pair.ui'

const meta = {
	title: 'Ports/MobileArtifactSheet',
	parameters: { layout: 'fullscreen', viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function ReactSheet({ name }: { name: MobileArtifactSheetCaseName }) {
	const config = mobileArtifactSheetCase(name)
	const [isOpen, setIsOpen] = useState(true)
	const [selectedId, setSelectedId] = useState(config.selectedArtifactId)
	const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered')
	return (
		<div className="flex flex-col h-dvh bg-background">
			<div className="flex items-center justify-between px-4 h-12 border-b border-border">
				<span className="text-sm font-medium">Session Detail</span>
			</div>
			<div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">
				Tap the menu icon to open artifacts
			</div>
			<MobileArtifactSheet
				isOpen={isOpen}
				onOpenChange={setIsOpen}
				artifacts={config.artifacts}
				selectedArtifactId={selectedId}
				selectedArtifactContent={config.selectedArtifactContent}
				onArtifactSelect={setSelectedId}
				onArtifactClose={() => setSelectedId(null)}
				viewMode={viewMode}
				onViewModeChange={setViewMode}
			/>
		</div>
	)
}

const render = (name: MobileArtifactSheetCaseName) => ({
	react: { render: () => <ReactSheet name={name} /> } satisfies Story,
	port: { render: () => <Island component={MobileArtifactSheetPairDemo} props={{ name }} /> } satisfies Story,
})

export const ReactList: Story = render('list').react
export const PortList: Story = render('list').port
export const ReactMarkdown: Story = render('markdown').react
export const PortMarkdown: Story = render('markdown').port
export const ReactEmpty: Story = render('empty').react
export const PortEmpty: Story = render('empty').port
export const ReactJson: Story = render('json').react
export const PortJson: Story = render('json').port

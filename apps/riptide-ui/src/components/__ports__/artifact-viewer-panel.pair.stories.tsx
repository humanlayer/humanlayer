import { Island } from '@humanlayer/ui/effect-ui/Island'
import { stageBridge } from '@humanlayer/ui/effect-ui/bridge'
import { HotkeysProvider } from '@humanlayer/react-hotkeys-hook'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { type ReactNode, useState } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'
import { SyncBridge } from '@/effect-ui/bridge-keys'

import { ArtifactViewerPanelContent } from '../ArtifactViewerPanel.ui'
import { ReactArtifactViewerPanel } from './ReactArtifactViewerPanel.reference'

const meta = { title: 'Ports/ArtifactViewerPanel', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const MARKDOWN = `# Artifact Viewer Panel

A sample document with **bold** text and a [link](https://example.com).

## Lists

- Apple
- Banana
- Cherry

\`\`\`typescript
const message = greet('World')
\`\`\`
`

const CODE = `export function useUser(userId: string) {
  return userId
}
`

const noop = () => {}

// The panel reads the sync context for HTML artifacts; none of these files is HTML, so it stays empty.
function Frame({ children }: { children: ReactNode }) {
	const [sync] = useState(() => ({}))
	// SAFETY: a story: nothing here reads a collection.
	stageBridge(SyncBridge, sync as never)
	return (
		// SAFETY: as above.
		<SyncContext.Provider value={sync as never}>
			<HotkeysProvider initiallyActiveScopes={['*', '.', 'artifactPanel']}>
				<div className="relative h-screen w-full bg-background">{children}</div>
			</HotkeysProvider>
		</SyncContext.Provider>
	)
}

interface Scenario {
	content: string
	fileName: string
	size: 'half' | 'full'
	artifactId?: string
	filePath?: string
}

const SCENARIOS = {
	half: { content: MARKDOWN, fileName: 'design-discussion.md', size: 'half' },
	full: { content: MARKDOWN, fileName: 'design-discussion.md', size: 'full' },
	code: { content: CODE, fileName: 'useUser.ts', size: 'half' },
	shared: {
		content: MARKDOWN,
		fileName: 'design-discussion.md',
		size: 'half',
		artifactId: '00000000-0000-0000-0000-000000000001',
		filePath: 'design-discussion.md',
	},
} satisfies Record<string, Scenario>

const react = (scenario: Scenario): Story => ({
	render: () => (
		<Frame>
			<ReactArtifactViewerPanel
				{...scenario}
				taskId="task-1"
				onSizeChange={noop}
				onClose={noop}
				hideShareableLinkOption={false}
			/>
		</Frame>
	),
})
const port = (scenario: Scenario): Story => ({
	render: () => (
		<Frame>
			<Island
				component={ArtifactViewerPanelContent}
				props={{ ...scenario, taskId: 'task-1', canClose: true, hotkeyScope: 'artifactPanel' }}
				onEmit={noop}
			/>
		</Frame>
	),
})

export const ReactHalf = react(SCENARIOS.half)
export const PortHalf = port(SCENARIOS.half)

export const ReactFull = react(SCENARIOS.full)
export const PortFull = port(SCENARIOS.full)

export const ReactCode = react(SCENARIOS.code)
export const PortCode = port(SCENARIOS.code)

export const ReactShared = react(SCENARIOS.shared)
export const PortShared = port(SCENARIOS.shared)

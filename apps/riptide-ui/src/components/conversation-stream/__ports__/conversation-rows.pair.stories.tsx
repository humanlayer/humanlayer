import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react'
import { type ReactNode, useState } from 'react'

import { useExpansionStore } from '@/hooks/stores/expansionStore'
import { useFocusStore } from '@/hooks/stores/focusStore'

import { CompactedHistoryRow } from '../CompactedHistoryRow.ui'
import { WiredContextCompactionRow } from '../WiredContextCompactionRow.ui'
import { WorkingBlockRow } from '../WorkingBlockRow.ui'
import type { WorkingBlock } from '../WorkingBlockRow'
import { ReactCompactedHistoryRow } from './ReactCompactedHistoryRow.reference'
import { ReactWiredContextCompactionRow } from './ReactWiredContextCompactionRow.reference'
import { ReactWorkingBlockRow } from './ReactWorkingBlockRow.reference'

const meta = { title: 'Ports/ConversationRows', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

// Seeds the stores before the rows read them, so the shot starts from a known focus and expansion state.
function Seed({
	focused = null,
	editorFocused = false,
	expandedCompactions = [],
	children,
}: {
	focused?: string | null
	editorFocused?: boolean
	expandedCompactions?: string[]
	children: ReactNode
}) {
	useState(() => {
		useFocusStore.setState({ focusedEventId: focused, isEditorFocused: editorFocused, focusSource: null })
		useExpansionStore.setState({
			expandedWorkBlocks: new Set(),
			expandedCompactions: new Set(expandedCompactions),
			compactionRevealCounts: new Map(),
		})
	})
	return (
		<div style={{ width: 720 }} className="bg-background text-foreground">
			{children}
		</div>
	)
}

const noop = () => {}
const never = () => false

const tool = (id: string, toolName: string, toolInputJson: string): ConversationEvent => ({
	id,
	sessionId: 'session-1',
	eventType: 'tool_call',
	createdAt: new Date('2026-01-01T00:00:00Z'),
	toolName,
	toolInputJson,
})

const bash = tool('e2', 'Bash', JSON.stringify({ command: 'bun run typecheck --filter @humanlayer/riptide-ui' }))

const block = (overrides: Partial<WorkingBlock> = {}): WorkingBlock => ({
	id: 'work-e1',
	events: [tool('e1', 'Read', JSON.stringify({ file_path: 'src/index.ts' })), bash],
	toolCallCount: 4,
	durationMs: 12_400,
	latestToolCall: bash,
	agentLines: [],
	hasPendingApproval: false,
	...overrides,
})

const agentLines: WorkingBlock['agentLines'] = [
	{ eventId: 'a1', name: 'Explore', description: 'Find the session reducers', isCompleted: true, hasPendingApproval: false },
	{ eventId: 'a2', name: 'Plan', description: 'Outline the migration steps', isCompleted: false, hasPendingApproval: true },
	{ eventId: 'a3', name: 'general-purpose', description: '', isCompleted: false, hasPendingApproval: false },
]

const compactedProps = { id: 'compacted-e9', eventCount: 1234, revealedCount: 25, isExpanded: false }

export const ReactCompactedCollapsed: Story = {
	render: () => (
		<Seed>
			<ReactCompactedHistoryRow {...compactedProps} />
		</Seed>
	),
}
export const PortCompactedCollapsed: Story = {
	render: () => (
		<Seed>
			<Island component={CompactedHistoryRow} props={compactedProps} />
		</Seed>
	),
}

export const ReactCompactedTruncated: Story = {
	render: () => (
		<Seed>
			<ReactCompactedHistoryRow {...compactedProps} isExpanded />
		</Seed>
	),
}
export const PortCompactedTruncated: Story = {
	render: () => (
		<Seed>
			<Island component={CompactedHistoryRow} props={{ ...compactedProps, isExpanded: true }} />
		</Seed>
	),
}

export const ReactCompactedSingle: Story = {
	render: () => (
		<Seed>
			<ReactCompactedHistoryRow id="compacted-e9" eventCount={1} revealedCount={1} isExpanded />
		</Seed>
	),
}
export const PortCompactedSingle: Story = {
	render: () => (
		<Seed>
			<Island
				component={CompactedHistoryRow}
				props={{ id: 'compacted-e9', eventCount: 1, revealedCount: 1, isExpanded: true }}
			/>
		</Seed>
	),
}

export const ReactCompactedFocused: Story = {
	render: () => (
		<Seed focused="compacted-e9">
			<ReactCompactedHistoryRow {...compactedProps} />
		</Seed>
	),
}
export const PortCompactedFocused: Story = {
	render: () => (
		<Seed focused="compacted-e9">
			<Island component={CompactedHistoryRow} props={compactedProps} />
		</Seed>
	),
}

export const ReactCompactedFocusedEditor: Story = {
	render: () => (
		<Seed focused="compacted-e9" editorFocused>
			<ReactCompactedHistoryRow {...compactedProps} />
		</Seed>
	),
}
export const PortCompactedFocusedEditor: Story = {
	render: () => (
		<Seed focused="compacted-e9" editorFocused>
			<Island component={CompactedHistoryRow} props={compactedProps} />
		</Seed>
	),
}

export const ReactWorkingFinished: Story = {
	render: () => (
		<Seed>
			<ReactWorkingBlockRow block={block()} isExpanded={false} isActive={false} />
		</Seed>
	),
}
export const PortWorkingFinished: Story = {
	render: () => (
		<Seed>
			<Island component={WorkingBlockRow} props={{ block: block(), isExpanded: false, isActive: false }} />
		</Seed>
	),
}

export const ReactWorkingMinutes: Story = {
	render: () => (
		<Seed>
			<ReactWorkingBlockRow
				block={block({ toolCallCount: 1, durationMs: 185_000 })}
				isExpanded={false}
				isActive={false}
			/>
		</Seed>
	),
}
export const PortWorkingMinutes: Story = {
	render: () => (
		<Seed>
			<Island
				component={WorkingBlockRow}
				props={{ block: block({ toolCallCount: 1, durationMs: 185_000 }), isExpanded: false, isActive: false }}
			/>
		</Seed>
	),
}

export const ReactWorkingActive: Story = {
	render: () => (
		<Seed>
			<ReactWorkingBlockRow block={block({ agentLines })} isExpanded={false} isActive />
		</Seed>
	),
}
export const PortWorkingActive: Story = {
	render: () => (
		<Seed>
			<Island component={WorkingBlockRow} props={{ block: block({ agentLines }), isExpanded: false, isActive: true }} />
		</Seed>
	),
}

export const ReactWorkingExpanded: Story = {
	render: () => (
		<Seed>
			<ReactWorkingBlockRow block={block({ agentLines })} isExpanded isActive={false} />
		</Seed>
	),
}
export const PortWorkingExpanded: Story = {
	render: () => (
		<Seed>
			<Island
				component={WorkingBlockRow}
				props={{ block: block({ agentLines }), isExpanded: true, isActive: false }}
			/>
		</Seed>
	),
}

export const ReactWorkingFocused: Story = {
	render: () => (
		<Seed focused="work-e1">
			<ReactWorkingBlockRow block={block({ agentLines })} isExpanded={false} isActive={false} />
		</Seed>
	),
}
export const PortWorkingFocused: Story = {
	render: () => (
		<Seed focused="work-e1">
			<Island
				component={WorkingBlockRow}
				props={{ block: block({ agentLines }), isExpanded: false, isActive: false }}
			/>
		</Seed>
	),
}

const compaction = { eventId: 'boundary-1', payload: { trigger: 'auto', preTokens: 180_000, postTokens: 24_000 } } as const
const summary = 'The agent migrated the **session reducers** and left the `legacy` store alone.'

export const ReactCompactionPlain: Story = {
	render: () => (
		<Seed>
			<ReactWiredContextCompactionRow
				{...compaction}
				isFocused={false}
				onFocusChange={noop}
				shouldIgnoreMouseEvent={never}
			/>
		</Seed>
	),
}
export const PortCompactionPlain: Story = {
	render: () => (
		<Seed>
			<Island
				component={WiredContextCompactionRow}
				props={{ ...compaction, isFocused: false, shouldIgnoreMouseEvent: never }}
			/>
		</Seed>
	),
}

export const ReactCompactionSummary: Story = {
	render: () => (
		<Seed>
			<ReactWiredContextCompactionRow
				{...compaction}
				summary={summary}
				isFocused={false}
				onFocusChange={noop}
				shouldIgnoreMouseEvent={never}
			/>
		</Seed>
	),
}
export const PortCompactionSummary: Story = {
	render: () => (
		<Seed>
			<Island
				component={WiredContextCompactionRow}
				props={{ ...compaction, summary, isFocused: false, shouldIgnoreMouseEvent: never }}
			/>
		</Seed>
	),
}

export const ReactCompactionSummaryOpen: Story = {
	render: () => (
		<Seed expandedCompactions={['boundary-1']}>
			<ReactWiredContextCompactionRow
				{...compaction}
				summary={summary}
				isFocused
				onFocusChange={noop}
				shouldIgnoreMouseEvent={never}
			/>
		</Seed>
	),
}
export const PortCompactionSummaryOpen: Story = {
	render: () => (
		<Seed expandedCompactions={['boundary-1']}>
			<Island
				component={WiredContextCompactionRow}
				props={{ ...compaction, summary, isFocused: true, shouldIgnoreMouseEvent: never }}
			/>
		</Seed>
	),
}

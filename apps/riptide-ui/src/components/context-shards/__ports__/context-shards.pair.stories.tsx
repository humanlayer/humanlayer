import type { UserContextShardRow } from '@humanlayer/riptide-api-contract/api/context-shards/list'
import type { Meta, StoryObj } from '@storybook/react'

import { ContextShardsTable } from '../ContextShardsTable'
import { ReactContextShardsTable } from './ReactContextShardsTable.reference'

const meta = { title: 'Ports/ContextShards', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const DAY = 24 * 60 * 60 * 1000
const BASE = Date.UTC(2025, 0, 1)

const row = (n: number, state: UserContextShardRow['state'], shardText: string): UserContextShardRow => ({
	id: `00000000-0000-4000-8000-00000000000${n}`,
	shardText,
	evidence: [],
	state,
	createdAt: BASE + n * DAY,
})

const rows = [
	row(1, 'enabled', 'The team deploys through the release branch and never pushes to main directly.'),
	row(2, 'disabled', 'Prefer bun over npm for every script in this repository.'),
	row(3, 'enabled', 'Tests that need containers run through the local services script.'),
	row(4, 'dismissed', 'Use the legacy launcher for all new sessions.'),
	row(5, 'dismissed', 'Sentry events are triaged every Monday.'),
]

const handlers = { onAlwaysOnChange: noop, onDismiss: noop, onRestore: noop }

export const ReactDefault: Story = { render: () => <ReactContextShardsTable rows={rows} {...handlers} /> }
export const PortDefault: Story = { render: () => <ContextShardsTable rows={rows} {...handlers} /> }

export const ReactPending: Story = {
	render: () => <ReactContextShardsTable rows={rows} pendingShardId={rows[0]?.id} {...handlers} />,
}
export const PortPending: Story = {
	render: () => <ContextShardsTable rows={rows} pendingShardId={rows[0]?.id} {...handlers} />,
}

export const ReactEmpty: Story = { render: () => <ReactContextShardsTable rows={[]} {...handlers} /> }
export const PortEmpty: Story = { render: () => <ContextShardsTable rows={[]} {...handlers} /> }

import type { UserContextShardRow } from '@humanlayer/riptide-api-contract/api/context-shards/list'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ContextShardsTable as ContextShardsTableUi, ContextShardsTableEvents } from './ContextShardsTable.ui'

export type ShardSort = 'newest' | 'oldest'
export type ShardStatusFilter = 'all' | UserContextShardRow['state']

export const sortLabels: Record<ShardSort, string> = {
	newest: 'Newest first',
	oldest: 'Oldest first',
}

export const statusFilterLabels: Record<ShardStatusFilter, string> = {
	all: 'All statuses',
	enabled: 'Enabled',
	disabled: 'Disabled',
	dismissed: 'Dismissed',
}

export function sortShards(rows: UserContextShardRow[], sort: ShardSort) {
	return [...rows].sort((left, right) => {
		switch (sort) {
			case 'oldest':
				return left.createdAt - right.createdAt
			case 'newest':
			default:
				return right.createdAt - left.createdAt
		}
	})
}

export interface ContextShardsTableProps {
	rows: UserContextShardRow[]
	pendingShardId?: string | null
	onAlwaysOnChange: (shardId: string, enabled: boolean) => void
	onDismiss: (shardId: string) => void
	onRestore: (shardId: string) => void
}

export function ContextShardsTable({
	rows,
	pendingShardId,
	onAlwaysOnChange,
	onDismiss,
	onRestore,
}: ContextShardsTableProps) {
	return (
		<Island
			component={ContextShardsTableUi}
			props={{ rows, pendingShardId }}
			onEmit={(event) =>
				ContextShardsTableEvents.match(event, {
					RequestedAlwaysOn: ({ shardId, enabled }) => onAlwaysOnChange(shardId, enabled),
					RequestedDismiss: ({ shardId }) => onDismiss(shardId),
					RequestedRestore: ({ shardId }) => onRestore(shardId),
				})
			}
		/>
	)
}

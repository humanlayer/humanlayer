import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type {
	UserContextShardRow,
	UserContextShardState,
} from '@humanlayer/riptide-api-contract/api/context-shards/list'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'

import { ContextShardsTable } from './ContextShardsTable.ui'

interface ContextShardsListData {
	data: UserContextShardRow[]
}

const ShardState = Schema.Literals(['enabled', 'disabled', 'dismissed'])

// `useQuery(api.contextShards.list.queryOptions({ input: {}, enabled: !!organizationId, refetchInterval: 30_000 }))`.
const listStream = bridgeStream(AuthBridge).pipe(
	Stream.map(({ organizationId }) => !!organizationId),
	Stream.changes,
	Stream.switchMap((enabled) =>
		apiQueryStream((api) =>
			api.queryClient.contextShards.list.queryOptions({ input: {}, enabled, refetchInterval: 30_000 }),
		),
	),
)

type ListResult = Stream.Success<typeof listStream>

const optimisticallySetState = async (shardId: string, state: UserContextShardState) => {
	const queryClient = readQueryClient()
	const listQueryKey = readApi().queryClient.contextShards.list.key()
	await queryClient.cancelQueries({ queryKey: listQueryKey })
	const previous = queryClient.getQueryData<ContextShardsListData>(listQueryKey)
	queryClient.setQueryData<ContextShardsListData>(listQueryKey, (current) =>
		current
			? {
					...current,
					data: current.data
						.map((shard) => (shard.id === shardId ? { ...shard, state } : shard))
						.sort(
							(left, right) => Number(left.state === 'dismissed') - Number(right.state === 'dismissed'),
						),
				}
			: current,
	)
	return previous
}

const restoreList = (previous?: ContextShardsListData) => {
	if (previous) {
		readQueryClient().setQueryData(readApi().queryClient.contextShards.list.key(), previous)
	}
}

const invalidateList = () =>
	readQueryClient().invalidateQueries({ queryKey: readApi().queryClient.contextShards.list.key() })

const ContextShardsPanelMessage = UiSchema.TaggedEnum({
	ChangedList: { list: opaque<ListResult>() },
	RequestedAlwaysOnShard: { shardId: Schema.String, enabled: Schema.Boolean },
	RequestedDismissShard: { shardId: Schema.String },
	RequestedRestoreShard: { shardId: Schema.String },
	SucceededUpdatePreference: { shardId: Schema.String },
	FailedUpdatePreference: { shardId: Schema.String },
	SucceededRestoreShard: { shardId: Schema.String },
	FailedRestoreShard: { shardId: Schema.String },
})

// `useMutation(api.contextShards.updatePreference.mutationOptions({ onMutate, onError, onSettled }))` and its `mutate`.
const UpdatePreference = Command.make(
	'app/context-shards/UpdatePreference',
	{ args: { shardId: Schema.String, shardState: ShardState } },
	({ shardId, shardState }) =>
		mutate(
			readApi().queryClient.contextShards.updatePreference.mutationOptions({
				onMutate: ({ shardId: id, shardState: state }) => optimisticallySetState(id, state),
				onError: (_error, _variables, previous) => {
					restoreList(previous)
					toast.error('Failed to update context shard')
				},
				onSettled: invalidateList,
			}),
			{ shardId, shardState },
		).pipe(
			Effect.match({
				onSuccess: () => ContextShardsPanelMessage.SucceededUpdatePreference({ shardId }),
				onFailure: () => ContextShardsPanelMessage.FailedUpdatePreference({ shardId }),
			}),
		),
)

const RestoreShard = Command.make(
	'app/context-shards/RestoreShard',
	{ args: { shardId: Schema.String } },
	({ shardId }) =>
		mutate(
			readApi().queryClient.contextShards.restore.mutationOptions({
				onMutate: ({ shardId: id }) => optimisticallySetState(id, 'disabled'),
				onError: (_error, _variables, previous) => {
					restoreList(previous)
					toast.error('Failed to restore context shard')
				},
				onSettled: invalidateList,
			}),
			{ shardId },
		).pipe(
			Effect.match({
				onSuccess: () => ContextShardsPanelMessage.SucceededRestoreShard({ shardId }),
				onFailure: () => ContextShardsPanelMessage.FailedRestoreShard({ shardId }),
			}),
		),
)

const whenSame = (current: string | null, shardId: string) => (current === shardId ? null : current)

/**
 * The organization's context shards: the list, polled every 30 seconds, over the table that edits it. The list is read
 * from the query cache, and every write updates the cache at once and rolls back when the server refuses.
 * Call: `ContextShardsPanel(h, { props: {} })`.
 */
export const ContextShardsPanel = Html.component({
	name: 'ContextShardsPanel',
	props: Schema.Struct({}),
	model: Schema.Struct({
		// Null until the query has reported once: the React hook's `isPending`.
		list: Schema.NullOr(opaque<ListResult>()),
		updatingShardId: Schema.NullOr(Schema.String),
		restoringShardId: Schema.NullOr(Schema.String),
	}),
	message: ContextShardsPanelMessage,
}).make({
	init: () => ({ list: null, updatingShardId: null, restoringShardId: null }),
	update: {
		ChangedList: ($, { list }) => $.evolve({ list }),
		RequestedAlwaysOnShard: ($, { shardId, enabled }) =>
			$.evolve({ updatingShardId: shardId }).run(
				UpdatePreference.make({ shardId, shardState: enabled ? 'enabled' : 'disabled' }),
			),
		RequestedDismissShard: ($, { shardId }) =>
			$.evolve({ updatingShardId: shardId }).run(UpdatePreference.make({ shardId, shardState: 'dismissed' })),
		RequestedRestoreShard: ($, { shardId }) =>
			$.evolve({ restoringShardId: shardId }).run(RestoreShard.make({ shardId })),
		SucceededUpdatePreference: ($, { shardId }) =>
			$.evolve({ updatingShardId: whenSame($.model.updatingShardId, shardId) }),
		FailedUpdatePreference: ($, { shardId }) =>
			$.evolve({ updatingShardId: whenSame($.model.updatingShardId, shardId) }),
		SucceededRestoreShard: ($, { shardId }) =>
			$.evolve({ restoringShardId: whenSame($.model.restoringShardId, shardId) }),
		FailedRestoreShard: ($, { shardId }) =>
			$.evolve({ restoringShardId: whenSame($.model.restoringShardId, shardId) }),
	},
	subscriptions: () => [
		Subscription.make(
			'context-shards-list',
			listStream.pipe(Stream.map((list) => ContextShardsPanelMessage.ChangedList({ list }))),
		),
	],
	view: (h, model) => {
		const { list } = model
		const pendingShardId = model.updatingShardId ?? model.restoringShardId
		const body = () => {
			if (list === null || list.isPending) {
				return h.div
					.class('border border-dashed border-border p-6 text-sm text-muted-foreground')
					.children('Loading context shards...')
			}
			if (list.isError) {
				return h.div
					.class('border border-destructive/50 p-6 text-sm text-destructive')
					.children('Failed to load context shards.')
			}
			return ContextShardsTable(h, {
				props: { rows: list.data.data, pendingShardId },
				onEmit: {
					RequestedAlwaysOn: ({ shardId, enabled }) =>
						ContextShardsPanelMessage.RequestedAlwaysOnShard({ shardId, enabled }),
					RequestedDismiss: ({ shardId }) => ContextShardsPanelMessage.RequestedDismissShard({ shardId }),
					RequestedRestore: ({ shardId }) => ContextShardsPanelMessage.RequestedRestoreShard({ shardId }),
				},
			})
		}
		return h.div
			.class('h-full overflow-y-auto p-3 sm:p-6')
			.children(
				h.div
					.class('mx-auto max-w-5xl')
					.children(
						h.div
							.class('mb-5')
							.children(
								h.h1.class('text-lg font-semibold').children('Context Shards'),
								h.p
									.class('mt-1 text-xs text-muted-foreground')
									.children(
										"Your organization's shared agent memory. Choose which shards apply to every new session you launch.",
									),
							),
						body(),
					),
			)
	},
})

import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Effect } from 'effect'

import { mutate, readApi } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

// `useBatchQueueDelivery()`: `batch` is this Stream (the settings store's `preferBatchQueueDelivery`), `setBatch` is
// `setBatchQueueDelivery` run in a Command. The switch moves first and moves back if the save fails; on that failure
// show `batchQueueSaveFailedMessage` as the toast `showToast` was:
//   Subscription.make('batch-queue-delivery', batchQueueDeliveryStream().pipe(Stream.map(ChangedBatch)))
//   SetBatchQueueDelivery = Command.make(..., ({ next }) => setBatchQueueDelivery(next).pipe(Effect.match({ ... })))
export const batchQueueDeliveryStream = () => zustandStream(useSettingsStore, (state) => state.preferBatchQueueDelivery)

export const batchQueueSaveFailedMessage = 'Could not save batch mode. Try again.'

export class BatchQueueSaveError extends Data.TaggedError('BatchQueueSaveError')<{ readonly cause: unknown }> {}

export const setBatchQueueDelivery = (next: boolean): Effect.Effect<void, BatchQueueSaveError> =>
	Effect.suspend(() => {
		const store = useSettingsStore.getState()
		store.setPreferBatchQueueDelivery(next)
		store.markMutationInFlight()
		return mutate(
			readApi().queryClient.auth.user.settings.update.mutationOptions({
				context: { silent: true },
				onSuccess: (data) => {
					useSettingsStore.setState({ _lastMutationAt: 0 })
					useSettingsStore.getState().applyServerSettings(data)
				},
				onError: (_error, variables) => {
					useSettingsStore.setState({ _lastMutationAt: 0 })
					if (variables.preferBatchQueueDelivery !== undefined) {
						useSettingsStore.getState().setPreferBatchQueueDelivery(!variables.preferBatchQueueDelivery)
					}
				},
			}),
			{ preferBatchQueueDelivery: next },
		)
	}).pipe(
		Effect.mapError((cause) => new BatchQueueSaveError({ cause })),
		Effect.asVoid,
	)

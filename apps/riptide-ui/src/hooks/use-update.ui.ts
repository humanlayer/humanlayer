import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { mutate, queryStream, readQueryClient } from '@/effect-ui/query.ui'
import { checkForUpdate, downloadUpdate, installAndRelaunch } from '@/integrations/desktop/updater'
import { captureException } from '@/integrations/sentry/sentry'
import { logger } from '@/lib/logger'
import { isDesktop } from '@/lib/utils'

import { useSettingsStore } from './stores/settingsStore'
import {
	type AvailableUpdate,
	CHECK_INTERVAL_MS,
	mapUpdateInfoToAvailableUpdate,
	UPDATE_CHECK_QUERY_KEY,
	UPDATE_INSTALL_MUTATION_KEY,
} from './use-update'

export const UpdateProviderMessage = UiSchema.TaggedEnum({
	ChangedAutoUpdateEnabled: { enabled: Schema.Boolean },
	ChangedUpdateCheck: {
		update: opaque<AvailableUpdate | null>(),
		isChecking: Schema.Boolean,
		lastCheckedAtMs: Schema.NullOr(Schema.Number),
	},
	RequestedCheckNow: {},
	RequestedStartUpdate: {},
	RequestedUpdateModalOpen: { open: Schema.Boolean },
	SucceededInstallUpdate: {},
	FailedInstallUpdate: {},
})

// The same queryFn the provider's `useQuery` ran.
const checkForUpdateQueryFn = async () => {
	try {
		const result = await checkForUpdate()
		return result ? mapUpdateInfoToAvailableUpdate(result) : null
	} catch (error) {
		logger.error('Update check failed', { error })
		captureException(error instanceof Error ? error : new Error(String(error)), {
			tags: { action: 'checkForUpdate' },
		})
		throw error
	}
}

const updateCheckOptions = (enabled: boolean) => ({
	queryKey: UPDATE_CHECK_QUERY_KEY,
	queryFn: checkForUpdateQueryFn,
	enabled,
	refetchInterval: CHECK_INTERVAL_MS,
	refetchIntervalInBackground: true,
	refetchOnWindowFocus: false,
	refetchOnReconnect: false,
	retry: false,
	networkMode: 'always' as const,
})

// The same mutation options the provider's `useMutation` had, so its `onError` still reports and toasts.
const installUpdateOptions = {
	mutationKey: UPDATE_INSTALL_MUTATION_KEY,
	mutationFn: async () => {
		await downloadUpdate((event) => {
			logger.debug('Update progress', { event })
		})
		await installAndRelaunch()
	},
	networkMode: 'always' as const,
	onError: (error: Error) => {
		// A rejection is not always an Error.
		const failure: unknown = error
		const message =
			failure instanceof Error ? failure.message : typeof failure === 'string' ? failure : 'Unknown error'
		logger.error('Update failed', { error })
		captureException(failure instanceof Error ? failure : new Error(message), {
			tags: { action: 'installUpdate' },
		})
		toast.error(`Update failed: ${message}`)
	},
}

// `startUpdate()` as an Effect that fails when the install does: nothing without an update or while an install is in flight.
export const startUpdateInstall = (hasUpdate: boolean): Effect.Effect<void, Error> =>
	Effect.suspend(() => {
		if (!hasUpdate || readQueryClient().isMutating({ mutationKey: UPDATE_INSTALL_MUTATION_KEY }) > 0) {
			return Effect.void
		}
		return mutate(installUpdateOptions, undefined)
	})

class CheckForUpdateError extends Data.TaggedError('CheckForUpdateError')<{ readonly cause: unknown }> {}

// `checkNow`: a manual check works with auto-update off, but never interrupts an install or cancels a check in flight.
const CheckForUpdateNow = Command.make('ui/CheckForUpdateNow', {}, () =>
	Effect.tryPromise({
		try: async () => {
			const queryClient = readQueryClient()
			if (queryClient.isMutating({ mutationKey: UPDATE_INSTALL_MUTATION_KEY }) > 0) {
				return
			}
			// fetchQuery joins a fetch already in flight, as `refetch({ cancelRefetch: false })` did.
			await queryClient.fetchQuery({ ...updateCheckOptions(true), staleTime: 0 })
		},
		catch: (cause) => new CheckForUpdateError({ cause }),
	}).pipe(Effect.ignore, Effect.as(Component.noop)),
)

const InstallUpdate = Command.make('ui/InstallUpdate', {}, () =>
	mutate(installUpdateOptions, undefined).pipe(
		Effect.match({
			onSuccess: () => UpdateProviderMessage.SucceededInstallUpdate(),
			onFailure: () => UpdateProviderMessage.FailedInstallUpdate(),
		}),
	),
)

// The port of `UpdateProvider` (`use-update.tsx`, whose context and `useUpdate` stay for React callers): it owns the
// update check, the install and the modal flag, and shares them with everything below it.
// Draw it as `UpdateProvider(h, { props: {}, view: () => children })`. A reader lists `reads: { updates: UpdateProvider }`
// (`optional: true` outside the provider) and reads `h.reads.updates` or `$.reads.updates`: `update`, `isChecking`,
// `isDownloading`, `lastCheckedAtMs` (the hook's `lastCheckedAt` Date, as a timestamp), `urgency`, `changelogUrl`,
// `updateModalOpen`. It acts with `$.send(UpdateProvider, UpdateProviderMessage.RequestedCheckNow())`,
// `RequestedStartUpdate()` and `RequestedUpdateModalOpen({ open })`, which replace `checkNow`, `startUpdate` and
// `setUpdateModalOpen`. They return no promise: read `isChecking` for progress.
export const UpdateProvider = Html.component({
	name: 'UiUpdateProvider',
	props: Schema.Struct({}),
	model: Schema.Struct({
		updateModalOpen: Schema.Boolean,
		autoUpdateEnabled: Schema.Boolean,
		isDownloading: Schema.Boolean,
		update: opaque<AvailableUpdate | null>(),
		isChecking: Schema.Boolean,
		lastCheckedAtMs: Schema.NullOr(Schema.Number),
	}),
	message: UpdateProviderMessage,
	shares: {
		value: ({ model }) => ({
			update: model.update,
			isChecking: model.isChecking,
			isDownloading: model.isDownloading,
			lastCheckedAtMs: model.lastCheckedAtMs,
			urgency: model.update?.urgency ?? ('normal' as const),
			changelogUrl: model.update?.changelogUrl ?? null,
			updateModalOpen: model.updateModalOpen,
		}),
		receives: ['RequestedCheckNow', 'RequestedStartUpdate', 'RequestedUpdateModalOpen'],
	},
}).make({
	init: () => ({
		updateModalOpen: false,
		autoUpdateEnabled: useSettingsStore.getState().autoUpdateEnabled,
		isDownloading: false,
		update: null,
		isChecking: false,
		lastCheckedAtMs: null,
	}),
	update: {
		ChangedAutoUpdateEnabled: ($, { enabled }) => $.evolve({ autoUpdateEnabled: enabled }),
		ChangedUpdateCheck: ($, { update, isChecking, lastCheckedAtMs }) =>
			$.evolve({ update, isChecking, lastCheckedAtMs }),
		RequestedCheckNow: ($) => $.evolve({}).run(CheckForUpdateNow.make({})),
		RequestedStartUpdate: ($) =>
			!$.model.update || $.model.isDownloading
				? $.model
				: $.evolve({ isDownloading: true }).run(InstallUpdate.make({})),
		RequestedUpdateModalOpen: ($, { open }) => $.evolve({ updateModalOpen: open }),
		SucceededInstallUpdate: ($) => $.evolve({ isDownloading: false }),
		FailedInstallUpdate: ($) => $.evolve({ isDownloading: false }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'auto-update-enabled',
			zustandStream(useSettingsStore, (state) => state.autoUpdateEnabled).pipe(
				Stream.map((enabled) => UpdateProviderMessage.ChangedAutoUpdateEnabled({ enabled })),
			),
		),
		Subscription.make(
			'update-check',
			[model.autoUpdateEnabled, model.isDownloading],
			([autoUpdateEnabled, isDownloading]) =>
				queryStream(updateCheckOptions(isDesktop() && autoUpdateEnabled && !isDownloading)).pipe(
					Stream.map((check) => {
						const lastCheckedTimestamp = Math.max(check.dataUpdatedAt, check.errorUpdatedAt)
						return UpdateProviderMessage.ChangedUpdateCheck({
							update: check.data ?? null,
							isChecking: check.isFetching,
							lastCheckedAtMs: lastCheckedTimestamp > 0 ? lastCheckedTimestamp : null,
						})
					}),
				),
		),
	],
})

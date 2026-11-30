import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { MarkdownRenderer } from '@/components/MarkdownRenderer.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { UpdateProvider, UpdateProviderMessage } from '@/hooks/use-update.ui'
import { readCachedAppVersion } from '@/hooks/useAppVersion'
import { appVersionStream } from '@/hooks/useAppVersion.ui'
import { buildConfig } from '@/lib/config'

const UpdatesSettingsSectionMessage = UiSchema.TaggedEnum({
	ChangedAutoUpdateEnabled: { enabled: Schema.Boolean },
	ChangedAppVersion: { version: Schema.NullOr(Schema.String) },
	ToggledAutoUpdate: { checked: Schema.Boolean },
	ClickedCheckForUpdates: {},
	ClickedReviewUpdate: {},
})

const SetAutoUpdateEnabled = Command.make(
	'app/settings/SetAutoUpdateEnabled',
	{ args: { enabled: Schema.Boolean } },
	({ enabled }) =>
		Effect.sync(() => useSettingsStore.getState().setAutoUpdateEnabled(enabled)).pipe(Effect.as(Component.noop)),
)

/**
 * The "Updates" settings page: the versions this build runs, the manual check and the update waiting, if any. The update
 * state is the `UpdateProvider`'s (`@/hooks/use-update.ui`), which must be above it. Draw it as
 * `UpdatesSettingsSection(h, { props: {} })`. The `?updateCheck=true` check of the route stays in the route.
 */
export const UpdatesSettingsSection = Html.component({
	name: 'UpdatesSettingsSection',
	props: Schema.Struct({}),
	model: Schema.Struct({
		appVersion: Schema.NullOr(Schema.String),
		autoUpdateEnabled: Schema.Boolean,
	}),
	message: UpdatesSettingsSectionMessage,
	reads: { updates: UpdateProvider },
	restore: false,
}).make({
	init: () => ({
		appVersion: readCachedAppVersion(),
		autoUpdateEnabled: useSettingsStore.getState().autoUpdateEnabled,
	}),
	update: {
		ChangedAutoUpdateEnabled: ($, { enabled }) => $.evolve({ autoUpdateEnabled: enabled }),
		ChangedAppVersion: ($, { version }) => $.evolve({ appVersion: version }),
		ToggledAutoUpdate: ($, { checked }) => $.run(SetAutoUpdateEnabled.make({ enabled: checked })),
		ClickedCheckForUpdates: ($) => $.send(UpdateProvider, UpdateProviderMessage.RequestedCheckNow()),
		ClickedReviewUpdate: ($) =>
			$.send(UpdateProvider, UpdateProviderMessage.RequestedUpdateModalOpen({ open: true })),
	},
	subscriptions: () => [
		Subscription.make(
			'auto-update-enabled',
			zustandStream(useSettingsStore, (state) => state.autoUpdateEnabled).pipe(
				Stream.map((enabled) => UpdatesSettingsSectionMessage.ChangedAutoUpdateEnabled({ enabled })),
			),
		),
		Subscription.make(
			'app-version',
			appVersionStream().pipe(
				Stream.map((version) => UpdatesSettingsSectionMessage.ChangedAppVersion({ version })),
			),
		),
	],
	view: (h, model) => {
		const { update, isChecking, isDownloading, lastCheckedAtMs } = h.reads.updates
		const { appVersion, autoUpdateEnabled } = model
		const versionRow = (name: string, value: string) =>
			h.div
				.class('flex justify-between')
				.children(
					h.span.class('text-muted-foreground').children(`${name}:`),
					h.span.class('text-foreground').children(value),
				)

		return h.div.class('space-y-6').children(
			import.meta.env.DEV
				? h.section.children(
						h.div.class('space-y-2').children(
							Label(h, { class: 'text-sm font-medium' }).children('Auto-Update (Dev)'),
							h.div.class('flex items-center justify-between gap-4').children(
								h.p
									.class('text-sm text-muted-foreground')
									.children(
										'Enable auto-update checking. Disable to suppress update polling errors during local development.',
									),
								Switch(h, {
									checked: autoUpdateEnabled,
									onCheckedChange: (checked) =>
										UpdatesSettingsSectionMessage.ToggledAutoUpdate({ checked }),
								}),
							),
						),
					)
				: null,
			h.section.children(
				h.h3.class('text-sm font-semibold mb-2 text-muted-foreground').children('Current Version'),
				h.div
					.class('bg-muted/50 rounded-md p-3 font-mono text-xs space-y-1')
					.children(
						appVersion ? versionRow('native', appVersion) : null,
						versionRow('build', buildConfig.version),
						versionRow('channel', buildConfig.channelName),
						versionRow('environment', buildConfig.sentryEnvironment),
					),
			),
			h.section.children(
				h.div.class('flex items-center justify-between gap-4').children(
					h.div.children(
						h.h3.class('text-sm font-semibold text-muted-foreground').children('Check for Updates'),
						lastCheckedAtMs !== null
							? h.p
									.class('text-xs text-muted-foreground mt-1')
									.children(`Last checked: ${new Date(lastCheckedAtMs).toLocaleTimeString()}`)
							: null,
					),
					Button(h, { variant: 'outline', size: 'sm' })
						.on('click', UpdatesSettingsSectionMessage.ClickedCheckForUpdates())
						.disabled(isChecking || isDownloading)
						.children(
							isChecking
								? [
										SyncGridAnimation(h, {
											variant: 'snake',
											size: 'xs',
											speed: 120,
											class: 'mr-2',
										}),
										'Checking…',
									]
								: 'Check for Updates',
						),
				),
			),
			update
				? h.section.children(
						h.h3.class('text-sm font-semibold mb-2 text-muted-foreground').children('Update Available'),
						h.div
							.class(
								'border border-[var(--terminal-success)]/30 bg-[var(--terminal-success)]/5 rounded-md p-3 space-y-3',
							)
							.children(
								h.div
									.class('flex items-center gap-4 font-mono text-sm')
									.children(
										h.span.class('text-muted-foreground').children(update.currentVersion),
										h.span.class('text-[var(--terminal-success)]').children(`→ v${update.version}`),
									),
								update.body.trim()
									? MarkdownRenderer(h, {
											key: 'update-notes',
											props: { content: update.body, sessionTaskId: null },
										})
									: null,
								Button(h, { variant: 'loud-success-cta', size: 'sm' })
									.on('click', UpdatesSettingsSectionMessage.ClickedReviewUpdate())
									.disabled(isDownloading)
									.children(
										isDownloading
											? [
													SyncGridAnimation(h, {
														variant: 'snake',
														size: 'xs',
														speed: 120,
														class: 'mr-2',
													}),
													'Installing…',
												]
											: 'Review Update & Restart',
									),
							),
					)
				: lastCheckedAtMs !== null
					? h.section.children(
							h.div
								.class('bg-muted/50 rounded-md p-3 text-sm text-muted-foreground')
								.children(`You're up to date! Running version ${buildConfig.version}.`),
						)
					: null,
			update
				? h.details
						.class('text-left w-full')
						.children(
							h.summary
								.class(
									'cursor-pointer font-mono text-sm text-muted-foreground hover:text-foreground transition-colors',
								)
								.children('Raw Server Response'),
							h.div
								.class('mt-2')
								.children(
									h.pre
										.class(
											'font-mono text-xs whitespace-pre-wrap bg-muted/50 rounded-md p-4 break-words overflow-auto max-h-64',
										)
										.children(JSON.stringify(update.rawJson, null, 2)),
								),
						)
				: null,
		)
	},
})

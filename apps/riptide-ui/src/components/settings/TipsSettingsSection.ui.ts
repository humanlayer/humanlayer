import type { View } from '@effect/ui'
import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useWorkspacePreferencesStore } from '@/hooks/stores/workspacePreferencesStore'
import { DISMISSED_TIP_TYPES_KEY, ITERATE_DIALOG_SILENCED_KEY, TIPS_SILENCED_KEY } from '@/lib/preferences'

// `useLocalStorage` (@uidotdev/usehooks) keeps JSON under the key and tells every reader with a window `storage` event; so does this, which keeps both worlds in step.
const readStoredJson = (key: string): string | null => window.localStorage.getItem(key)

const writeStoredJson = (key: string, value: unknown) => {
	const stringified = JSON.stringify(value)
	window.localStorage.setItem(key, stringified)
	window.dispatchEvent(new StorageEvent('storage', { key, newValue: stringified }))
}

const storedJsonStream = (key: string): Stream.Stream<string | null> =>
	storeStream({
		subscribe: (changed) => {
			window.addEventListener('storage', changed)
			return () => window.removeEventListener('storage', changed)
		},
		read: () => readStoredJson(key),
	})

const booleanOf = (raw: string | null): boolean => {
	const parsed: unknown = raw ? JSON.parse(raw) : false
	return parsed === true
}

const stringsOf = (raw: string | null): ReadonlyArray<string> => {
	const parsed: unknown = raw ? JSON.parse(raw) : []
	return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : []
}

const BooleanPreferenceKey = Schema.Literals([TIPS_SILENCED_KEY, ITERATE_DIALOG_SILENCED_KEY])
const SettingName = Schema.Literals([
	'bypassNudgeSilenced',
	'fastModeWarningAcknowledged',
	'confirmBeforeInterruptingSubAgents',
])

export const TipsSettingsSectionMessage = UiSchema.TaggedEnum({
	ChangedTipsSilenced: { value: Schema.Boolean },
	ChangedDismissedTipTypes: { value: Schema.Array(Schema.String) },
	ChangedIterateDialogSilenced: { value: Schema.Boolean },
	ChangedBypassNudgeSilenced: { value: Schema.Boolean },
	ChangedFastModeWarningAcknowledged: { value: Schema.Boolean },
	ChangedConfirmBeforeInterruptingSubAgents: { value: Schema.Boolean },
	ChangedLargeWorkspaceAlwaysAllow: { value: Schema.Boolean },
	ToggledShowPhaseTips: { checked: Schema.Boolean },
	ToggledShowIterateConfirmation: { checked: Schema.Boolean },
	ToggledShowBypassNudge: { checked: Schema.Boolean },
	ToggledShowFastModeWarning: { checked: Schema.Boolean },
	ToggledConfirmInterruptingSubAgents: { checked: Schema.Boolean },
	ClickedResetTipsDisplay: {},
	ClickedResetLargeWorkspace: {},
})

// What `useLocalStorage` did on mount: write the default for a key nothing stored yet.
export const EnsureTipPreferences = Command.make('app/settings/EnsureTipPreferences', { args: {} }, () =>
	Effect.sync(() => {
		if (readStoredJson(TIPS_SILENCED_KEY) === null) {
			writeStoredJson(TIPS_SILENCED_KEY, false)
		}
		if (readStoredJson(DISMISSED_TIP_TYPES_KEY) === null) {
			writeStoredJson(DISMISSED_TIP_TYPES_KEY, [])
		}
		if (readStoredJson(ITERATE_DIALOG_SILENCED_KEY) === null) {
			writeStoredJson(ITERATE_DIALOG_SILENCED_KEY, false)
		}
	}).pipe(Effect.as(Component.noop)),
)

export const WriteBooleanPreference = Command.make(
	'app/settings/WriteBooleanPreference',
	{ args: { key: BooleanPreferenceKey, value: Schema.Boolean } },
	({ key, value }) => Effect.sync(() => writeStoredJson(key, value)).pipe(Effect.as(Component.noop)),
)

export const WriteTipSetting = Command.make(
	'app/settings/WriteTipSetting',
	{ args: { name: SettingName, value: Schema.Boolean } },
	({ name, value }) =>
		Effect.sync(() => {
			const settings = useSettingsStore.getState()
			if (name === 'bypassNudgeSilenced') {
				settings.setBypassNudgeSilenced(value)
			} else if (name === 'fastModeWarningAcknowledged') {
				settings.setFastModeWarningAcknowledged(value)
			} else {
				settings.setConfirmBeforeInterruptingSubAgents(value)
			}
		}).pipe(Effect.as(Component.noop)),
)

export const ResetTipsDisplay = Command.make('app/settings/ResetTipsDisplay', { args: {} }, () =>
	Effect.sync(() => {
		writeStoredJson(DISMISSED_TIP_TYPES_KEY, [])
		writeStoredJson(ITERATE_DIALOG_SILENCED_KEY, false)
		useSettingsStore.getState().setBypassNudgeSilenced(false)
		useSettingsStore.getState().setFastModeWarningAcknowledged(false)
		toast.success('Tips display preferences reset')
	}).pipe(Effect.as(Component.noop)),
)

export const ResetLargeWorkspace = Command.make('app/settings/ResetLargeWorkspace', { args: {} }, () =>
	Effect.sync(() => {
		useWorkspacePreferencesStore.getState().setLargeWorkspaceAlwaysAllow(false)
		toast.success('Large workspace preference reset')
	}).pipe(Effect.as(Component.noop)),
)

const SettingRow = <Msg, C extends View.Children<Msg>>(
	h: Html.H<Msg>,
	input: { readonly title: string; readonly description: string; readonly children: C },
) =>
	h.div
		.class('space-y-2')
		.children(
			Label(h, { class: 'text-sm font-medium' }).children(input.title),
			h.div
				.class('flex items-center justify-between gap-4')
				.children(h.p.class('text-sm text-muted-foreground').children(input.description), input.children),
		)

export const TipsSettingsSection = Html.component({
	name: 'TipsSettingsSection',
	model: Schema.Struct({
		bypassNudgeSilenced: Schema.Boolean,
		fastModeWarningAcknowledged: Schema.Boolean,
		confirmBeforeInterruptingSubAgents: Schema.Boolean,
		tipsSilenced: Schema.Boolean,
		dismissedTipTypes: Schema.Array(Schema.String),
		iterateDialogSilenced: Schema.Boolean,
		largeWorkspaceAlwaysAllow: Schema.Boolean,
	}),
	message: TipsSettingsSectionMessage,
}).make({
	init: ($) => {
		const settings = useSettingsStore.getState()
		return $.set({
			bypassNudgeSilenced: settings.bypassNudgeSilenced,
			fastModeWarningAcknowledged: settings.fastModeWarningAcknowledged,
			confirmBeforeInterruptingSubAgents: settings.confirmBeforeInterruptingSubAgents,
			tipsSilenced: booleanOf(readStoredJson(TIPS_SILENCED_KEY)),
			dismissedTipTypes: stringsOf(readStoredJson(DISMISSED_TIP_TYPES_KEY)),
			iterateDialogSilenced: booleanOf(readStoredJson(ITERATE_DIALOG_SILENCED_KEY)),
			largeWorkspaceAlwaysAllow: useWorkspacePreferencesStore.getState().largeWorkspaceAlwaysAllow,
		}).run(EnsureTipPreferences.make({}))
	},
	update: {
		ChangedTipsSilenced: ($, { value }) => $.evolve({ tipsSilenced: value }),
		ChangedDismissedTipTypes: ($, { value }) => $.evolve({ dismissedTipTypes: value }),
		ChangedIterateDialogSilenced: ($, { value }) => $.evolve({ iterateDialogSilenced: value }),
		ChangedBypassNudgeSilenced: ($, { value }) => $.evolve({ bypassNudgeSilenced: value }),
		ChangedFastModeWarningAcknowledged: ($, { value }) => $.evolve({ fastModeWarningAcknowledged: value }),
		ChangedConfirmBeforeInterruptingSubAgents: ($, { value }) =>
			$.evolve({ confirmBeforeInterruptingSubAgents: value }),
		ChangedLargeWorkspaceAlwaysAllow: ($, { value }) => $.evolve({ largeWorkspaceAlwaysAllow: value }),
		ToggledShowPhaseTips: ($, { checked }) =>
			$.evolve({ tipsSilenced: !checked }).run(
				WriteBooleanPreference.make({ key: TIPS_SILENCED_KEY, value: !checked }),
			),
		ToggledShowIterateConfirmation: ($, { checked }) =>
			$.evolve({ iterateDialogSilenced: !checked }).run(
				WriteBooleanPreference.make({ key: ITERATE_DIALOG_SILENCED_KEY, value: !checked }),
			),
		ToggledShowBypassNudge: ($, { checked }) =>
			$.evolve({ bypassNudgeSilenced: !checked }).run(
				WriteTipSetting.make({ name: 'bypassNudgeSilenced', value: !checked }),
			),
		ToggledShowFastModeWarning: ($, { checked }) =>
			$.evolve({ fastModeWarningAcknowledged: !checked }).run(
				WriteTipSetting.make({ name: 'fastModeWarningAcknowledged', value: !checked }),
			),
		ToggledConfirmInterruptingSubAgents: ($, { checked }) =>
			$.evolve({ confirmBeforeInterruptingSubAgents: checked }).run(
				WriteTipSetting.make({ name: 'confirmBeforeInterruptingSubAgents', value: checked }),
			),
		ClickedResetTipsDisplay: ($) =>
			$.evolve({
				dismissedTipTypes: [],
				iterateDialogSilenced: false,
				bypassNudgeSilenced: false,
				fastModeWarningAcknowledged: false,
			}).run(ResetTipsDisplay.make({})),
		ClickedResetLargeWorkspace: ($) =>
			$.evolve({ largeWorkspaceAlwaysAllow: false }).run(ResetLargeWorkspace.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'tips-silenced',
			storedJsonStream(TIPS_SILENCED_KEY).pipe(
				Stream.map((raw) => TipsSettingsSectionMessage.ChangedTipsSilenced({ value: booleanOf(raw) })),
			),
		),
		Subscription.make(
			'dismissed-tip-types',
			storedJsonStream(DISMISSED_TIP_TYPES_KEY).pipe(
				Stream.map((raw) => TipsSettingsSectionMessage.ChangedDismissedTipTypes({ value: stringsOf(raw) })),
			),
		),
		Subscription.make(
			'iterate-dialog-silenced',
			storedJsonStream(ITERATE_DIALOG_SILENCED_KEY).pipe(
				Stream.map((raw) => TipsSettingsSectionMessage.ChangedIterateDialogSilenced({ value: booleanOf(raw) })),
			),
		),
		Subscription.make(
			'bypass-nudge-silenced',
			zustandStream(useSettingsStore, (state) => state.bypassNudgeSilenced).pipe(
				Stream.map((value) => TipsSettingsSectionMessage.ChangedBypassNudgeSilenced({ value })),
			),
		),
		Subscription.make(
			'fast-mode-warning-acknowledged',
			zustandStream(useSettingsStore, (state) => state.fastModeWarningAcknowledged).pipe(
				Stream.map((value) => TipsSettingsSectionMessage.ChangedFastModeWarningAcknowledged({ value })),
			),
		),
		Subscription.make(
			'confirm-before-interrupting-sub-agents',
			zustandStream(useSettingsStore, (state) => state.confirmBeforeInterruptingSubAgents).pipe(
				Stream.map((value) => TipsSettingsSectionMessage.ChangedConfirmBeforeInterruptingSubAgents({ value })),
			),
		),
		Subscription.make(
			'large-workspace-always-allow',
			zustandStream(useWorkspacePreferencesStore, (state) => state.largeWorkspaceAlwaysAllow).pipe(
				Stream.map((value) => TipsSettingsSectionMessage.ChangedLargeWorkspaceAlwaysAllow({ value })),
			),
		),
	],
	view: (h, model) =>
		h.div.class('space-y-4').children(
			SettingRow(h, {
				title: 'Show Phase Tips',
				description: 'Auto-focus the Tips sidebar tab when RPI workflow phases are active.',
				children: [
					Switch(h, {
						checked: !model.tipsSilenced,
						onCheckedChange: (checked) => TipsSettingsSectionMessage.ToggledShowPhaseTips({ checked }),
					}),
				],
			}),
			SettingRow(h, {
				title: 'Show Iterate Confirmation Dialog',
				description:
					'Show a confirmation dialog before launching iterate sessions from the context warning button.',
				children: [
					Switch(h, {
						checked: !model.iterateDialogSilenced,
						onCheckedChange: (checked) =>
							TipsSettingsSectionMessage.ToggledShowIterateConfirmation({ checked }),
					}),
				],
			}),
			SettingRow(h, {
				title: 'Show Bypass Permissions Nudge',
				description: 'Suggest enabling bypass permissions after multiple tool call approvals.',
				children: [
					Switch(h, {
						checked: !model.bypassNudgeSilenced,
						onCheckedChange: (checked) => TipsSettingsSectionMessage.ToggledShowBypassNudge({ checked }),
					}),
				],
			}),
			SettingRow(h, {
				title: 'Show Fast Mode Warning',
				description: 'Warn about priority-tier usage charges before enabling Fast Mode.',
				children: [
					Switch(h, {
						checked: !model.fastModeWarningAcknowledged,
						onCheckedChange: (checked) =>
							TipsSettingsSectionMessage.ToggledShowFastModeWarning({ checked }),
					}),
				],
			}),
			SettingRow(h, {
				title: 'Confirm Before Interrupting Sub-Agents',
				description: 'Show a confirmation dialog before interrupting sessions with running sub-agents.',
				children: [
					Switch(h, {
						checked: model.confirmBeforeInterruptingSubAgents,
						onCheckedChange: (checked) =>
							TipsSettingsSectionMessage.ToggledConfirmInterruptingSubAgents({ checked }),
					}),
				],
			}),
			SettingRow(h, {
				title: 'Reset Tips Display Preferences',
				description: 'Tips sidebar tabs will be restored and will appear until dismissed again.',
				children: [
					Button(h, { variant: 'outline', size: 'sm' })
						.on('click', TipsSettingsSectionMessage.ClickedResetTipsDisplay())
						.disabled(
							model.dismissedTipTypes.length === 0 &&
								!model.iterateDialogSilenced &&
								!model.bypassNudgeSilenced &&
								!model.fastModeWarningAcknowledged,
						)
						.children('Reset'),
				],
			}),
			SettingRow(h, {
				title: 'Always Allow Large Workspace Setup',
				description:
					'When enabled, worktree-now setup skips the large-workspace confirmation dialog (shown when a workspace has more than 5 repos).',
				children: [
					Button(h, { variant: 'outline', size: 'sm' })
						.on('click', TipsSettingsSectionMessage.ClickedResetLargeWorkspace())
						.disabled(!model.largeWorkspaceAlwaysAllow)
						.children('Reset'),
				],
			}),
		),
})

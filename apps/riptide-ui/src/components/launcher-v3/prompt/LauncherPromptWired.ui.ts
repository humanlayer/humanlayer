import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'

import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import {
	agentCommandDiscoveryEnabledStream,
	agentSlashCommandRowsStream,
	discoverWorkspaceAgentCommandsStream,
	resolveAgentSlashCommands,
	settleWorkspacePath,
} from '@/hooks/live-queries/use-agent-slash-commands.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { LauncherV3FormValues } from '@/modules/launcher-v3/launcher-v3-form'

import { LAUNCHER_FALLBACK_SLASH_COMMANDS } from './launcher-slash-commands'
import { LauncherPrompt } from './LauncherPrompt.ui'

type LauncherPromptValue = LauncherV3FormValues['prompt']
type SlashCommandRowsRead = Stream.Success<ReturnType<typeof agentSlashCommandRowsStream>>

// The form's `prompt`, `hostId`, `agent` and `directory` values come in as props, and a change goes out as an event.
// `submittable` and `acceptsFilePaste` stand for the React `onSubmit` and `onFilePaste` being given.
export const LauncherPromptWiredProps = Schema.Struct({
	prompt: opaque<LauncherPromptValue>(),
	hostId: Schema.NullOr(Schema.String),
	agent: opaque<LauncherV3FormValues['agent']>(),
	directory: Schema.String,
	disabled: Schema.optional(Schema.Boolean),
	acceptsFilePaste: Schema.optional(Schema.Boolean),
	submittable: Schema.optional(Schema.Boolean),
})

export const LauncherPromptWiredModel = Schema.Struct({
	sendMessageKeybinding: Schema.Literals(['enter', 'mod+enter']),
	discoveryEnabled: Schema.Boolean,
	rowsRead: opaque<SlashCommandRowsRead>(),
	// `useDebounce(workspacePath?.trim() ?? '', 500)`.
	settledWorkspacePath: Schema.String,
})

export const LauncherPromptWiredMessage = UiSchema.TaggedEnum({
	ChangedSendMessageKeybinding: { keybinding: Schema.Literals(['enter', 'mod+enter']) },
	ChangedDiscoveryEnabled: { enabled: Schema.Boolean },
	ChangedSlashCommandRows: { read: opaque<SlashCommandRowsRead>() },
	SettledWorkspacePath: { path: Schema.String },
	ChangedPrompt: { value: opaque<LauncherPromptValue>() },
	BlurredPrompt: {},
	PastedFiles: { files: Schema.Array(Schema.instanceOf(File)) },
	RequestedSubmit: {},
})

export const LauncherPromptWiredEvents = UiSchema.TaggedEnum({
	ChangedPrompt: { value: opaque<LauncherPromptValue>() },
	BlurredPrompt: {},
	PastedFiles: { files: Schema.Array(Schema.instanceOf(File)) },
	RequestedSubmit: {},
})

/**
 * `LauncherPromptWired(h, { props: { prompt, hostId, agent, directory, disabled?, acceptsFilePaste?, submittable? },
 * onEmit: { ChangedPrompt: ({ value }) => msg, BlurredPrompt, PastedFiles: ({ files }) => msg, RequestedSubmit } })`:
 * the composer's prompt, with the slash commands the agent on the selected host reported for the directory.
 */
export const LauncherPromptWired = Html.component({
	name: 'LauncherPromptWired',
	props: LauncherPromptWiredProps,
	model: LauncherPromptWiredModel,
	message: LauncherPromptWiredMessage,
	events: LauncherPromptWiredEvents,
}).make({
	init: ($) => ({
		sendMessageKeybinding: useSettingsStore.getState().sendMessageKeybinding,
		discoveryEnabled: useSettingsStore.getState().agentCommandDiscoveryEnabled,
		rowsRead: noLiveQueryRead(),
		settledWorkspacePath: $.props.directory.trim(),
	}),
	update: {
		ChangedSendMessageKeybinding: ($, { keybinding }) => $.evolve({ sendMessageKeybinding: keybinding }),
		ChangedDiscoveryEnabled: ($, { enabled }) => $.evolve({ discoveryEnabled: enabled }),
		ChangedSlashCommandRows: ($, { read }) => $.evolve({ rowsRead: read }),
		SettledWorkspacePath: ($, { path }) => $.evolve({ settledWorkspacePath: path }),
		ChangedPrompt: ($, { value }) => $.emit(LauncherPromptWiredEvents.ChangedPrompt({ value })),
		BlurredPrompt: ($) => $.emit(LauncherPromptWiredEvents.BlurredPrompt()),
		PastedFiles: ($, { files }) => $.emit(LauncherPromptWiredEvents.PastedFiles({ files })),
		RequestedSubmit: ($) => $.emit(LauncherPromptWiredEvents.RequestedSubmit()),
	},
	subscriptions: ({ model, props }) => {
		const { hostId, agent, directory } = props
		const rows = model.rowsRead.data
		const alreadyReported = rows?.some((row) => row.workspace_path === model.settledWorkspacePath) ?? false
		return [
			Subscription.make(
				'send-message-keybinding',
				zustandStream(useSettingsStore, (state) => state.sendMessageKeybinding).pipe(
					Stream.map((keybinding) => LauncherPromptWiredMessage.ChangedSendMessageKeybinding({ keybinding })),
				),
			),
			Subscription.make(
				'discovery-enabled',
				agentCommandDiscoveryEnabledStream().pipe(
					Stream.map((enabled) => LauncherPromptWiredMessage.ChangedDiscoveryEnabled({ enabled })),
				),
			),
			Subscription.make('slash-command-rows', [hostId, agent, model.discoveryEnabled], () =>
				agentSlashCommandRowsStream({ hostId, agent, discoveryEnabled: model.discoveryEnabled }).pipe(
					Stream.map((read) => LauncherPromptWiredMessage.ChangedSlashCommandRows({ read })),
				),
			),
			Subscription.make('settle-workspace-path', [directory.trim()], ([path]) =>
				Stream.fromEffect(
					settleWorkspacePath(path).pipe(
						Effect.map((settled) => LauncherPromptWiredMessage.SettledWorkspacePath({ path: settled })),
					),
				),
			),
			Subscription.make(
				'discover-workspace-agent-commands',
				[
					hostId,
					agent === 'claude',
					model.settledWorkspacePath,
					model.discoveryEnabled && model.rowsRead.isReady,
					alreadyReported,
				],
				([discoverHostId, isClaude, settledWorkspacePath, enabled, reported]) =>
					discoverWorkspaceAgentCommandsStream({
						hostId: discoverHostId,
						agent: isClaude ? 'claude' : null,
						settledWorkspacePath,
						enabled,
						alreadyReported: reported,
					}),
			),
		]
	},
	view: (h, model) => {
		const { prompt, hostId, agent, directory } = h.props
		const slashCommands = resolveAgentSlashCommands({
			rows: model.rowsRead.data,
			discoveryEnabled: model.discoveryEnabled,
			hostId,
			agent,
			workspacePath: directory,
			fallbackCommands: LAUNCHER_FALLBACK_SLASH_COMMANDS,
			omitStartOfMessageOnly: true,
		})
		return LauncherPrompt(h, {
			props: {
				prompt,
				disabled: h.props.disabled,
				acceptsFilePaste: h.props.acceptsFilePaste,
				submittable: h.props.submittable,
				submitShortcut: model.sendMessageKeybinding,
				slashCommands,
			},
			onEmit: {
				ChangedPrompt: ({ value }) => LauncherPromptWiredMessage.ChangedPrompt({ value }),
				BlurredPrompt: () => LauncherPromptWiredMessage.BlurredPrompt(),
				PastedFiles: ({ files }) => LauncherPromptWiredMessage.PastedFiles({ files }),
				RequestedSubmit: () => LauncherPromptWiredMessage.RequestedSubmit(),
			},
		})
	},
})

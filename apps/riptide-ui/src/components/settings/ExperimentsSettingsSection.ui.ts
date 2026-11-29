import { Command, Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ExperimentFlagName } from '@humanlayer/db/tables/user-settings'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Tooltip, TooltipContent, TooltipDivTrigger, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isDefinedError } from '@orpc/client'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { MinimalistUiSetting } from '@/components/settings/MinimalistUiSetting.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { mutate, readApi } from '@/effect-ui/query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { openCloudUrl } from '@/lib/url-opener'
import { getOrgSettingsUrl } from '@/utils/artifact-links'

type UserSettingsInput = Parameters<ReturnType<typeof readApi>['client']['auth']['user']['settings']['update']>[0]

// The flags this page flips: the two server-synced ones, Projects V2 and the experiment flags.
const EXPERIMENT_FLAGS = [
	'daemonDrivenWorkspaceSetupEnabled',
	'diffViewerEnabled',
	'agentCommandDiscoveryEnabled',
	'thinkingVerbsDisabled',
	'scratchPadEnabled',
	'githubPrPanelEnabled',
	'useFoldCodingAgent',
	'claudeInAppSignInEnabled',
	'codexInAppSignInEnabled',
	'hostStatsEnabled',
	'roundedCornersEnabled',
] as const satisfies readonly ExperimentFlagName[]

const SettingFlag = Schema.Literals([
	'experimentalSubagentsEnabled',
	'haikuResearchSubagentsEnabled',
	'projectsV2Enabled',
	...EXPERIMENT_FLAGS,
])
type SettingFlag = typeof SettingFlag.Type

const ExperimentsSettings = Schema.Struct({
	experimentalSubagentsEnabled: Schema.Boolean,
	haikuResearchSubagentsEnabled: Schema.Boolean,
	daemonDrivenWorkspaceSetupEnabled: Schema.Boolean,
	diffViewerEnabled: Schema.Boolean,
	scratchPadEnabled: Schema.Boolean,
	githubPrPanelEnabled: Schema.Boolean,
	roundedCornersEnabled: Schema.Boolean,
	useFoldCodingAgent: Schema.Boolean,
	thinkingVerbsDisabled: Schema.Boolean,
	agentCommandDiscoveryEnabled: Schema.Boolean,
	claudeInAppSignInEnabled: Schema.Boolean,
	codexInAppSignInEnabled: Schema.Boolean,
	hostStatsEnabled: Schema.Boolean,
	projectsV2Enabled: Schema.Boolean,
	orgSubagentsEnabled: Schema.Boolean,
	orgHaikuResearchSubagentsEnabled: Schema.Boolean,
})
type ExperimentsSettings = typeof ExperimentsSettings.Type

const selectSettings = (state: ReturnType<typeof useSettingsStore.getState>): ExperimentsSettings => ({
	experimentalSubagentsEnabled: state.experimentalSubagentsEnabled,
	haikuResearchSubagentsEnabled: state.haikuResearchSubagentsEnabled,
	daemonDrivenWorkspaceSetupEnabled: state.daemonDrivenWorkspaceSetupEnabled,
	diffViewerEnabled: state.diffViewerEnabled,
	scratchPadEnabled: state.scratchPadEnabled,
	githubPrPanelEnabled: state.githubPrPanelEnabled,
	roundedCornersEnabled: state.roundedCornersEnabled,
	useFoldCodingAgent: state.useFoldCodingAgent,
	thinkingVerbsDisabled: state.thinkingVerbsDisabled,
	agentCommandDiscoveryEnabled: state.agentCommandDiscoveryEnabled,
	claudeInAppSignInEnabled: state.claudeInAppSignInEnabled,
	codexInAppSignInEnabled: state.codexInAppSignInEnabled,
	hostStatsEnabled: state.hostStatsEnabled,
	projectsV2Enabled: state.projectsV2Enabled,
	orgSubagentsEnabled: state.orgSettings.experimentalSubagentsEnabled,
	orgHaikuResearchSubagentsEnabled: state.orgSettings.haikuResearchSubagentsEnabled,
})

const sameSettings = (left: ExperimentsSettings, right: ExperimentsSettings) => {
	const rightValues = new Map(Object.entries(right))
	return Object.entries(left).every(([key, value]) => rightValues.get(key) === value)
}

const isAdminOf = (auth: { readonly roles: readonly string[] | null | undefined }) =>
	auth.roles?.includes('admin') === true

export const ExperimentsSettingsSectionMessage = UiSchema.TaggedEnum({
	ChangedSettings: { settings: ExperimentsSettings },
	ChangedAdmin: { isAdmin: Schema.Boolean },
	ToggledSetting: { flag: SettingFlag, checked: Schema.Boolean },
	ClickedOpenOrganizationSettings: {},
	SucceededUpdateUserSettings: { id: Schema.Number },
	FailedUpdateUserSettings: { id: Schema.Number },
})

// Writes the local value first, then asks the server, as the toggles did. A flag the server stores under `experiments` goes there.
const settingsInput = (flag: SettingFlag, checked: boolean): UserSettingsInput => {
	if (flag === 'experimentalSubagentsEnabled') {
		useSettingsStore.getState().setExperimentalSubagentsEnabled(checked)
		return { experimentalSubagentsEnabled: checked }
	}
	if (flag === 'haikuResearchSubagentsEnabled') {
		useSettingsStore.getState().setHaikuResearchSubagentsEnabled(checked)
		return { haikuResearchSubagentsEnabled: checked }
	}
	if (flag === 'projectsV2Enabled') {
		useSettingsStore.getState().setProjectsV2Enabled(true)
		return { projectsV2Enabled: true }
	}
	useSettingsStore.setState({ [flag]: checked })
	return { experiments: { [flag]: checked } }
}

export const UpdateUserSettings = Command.make(
	'app/settings/UpdateUserSettings',
	{ args: { id: Schema.Number, flag: SettingFlag, checked: Schema.Boolean } },
	({ id, flag, checked }) =>
		Effect.suspend(() => {
			const input = settingsInput(flag, checked)
			useSettingsStore.getState().markMutationInFlight()
			return mutate(
				readApi().queryClient.auth.user.settings.update.mutationOptions({
					onSuccess: (data) => {
						// Reset the guard before applying so the authoritative response is fully applied
						useSettingsStore.setState({ _lastMutationAt: 0 })
						useSettingsStore.getState().applyServerSettings(data)
					},
					onError: (error) => {
						useSettingsStore.setState({ _lastMutationAt: 0 })
						if (isDefinedError(error) && error.code === 'FEATURE_DISABLED_BY_ORG') {
							toast.error('Feature disabled by organization')
						}
					},
				}),
				input,
			)
		}).pipe(
			Effect.match({
				onSuccess: () => ExperimentsSettingsSectionMessage.SucceededUpdateUserSettings({ id }),
				onFailure: () => ExperimentsSettingsSectionMessage.FailedUpdateUserSettings({ id }),
			}),
		),
)

const OpenOrganizationSettings = Command.make('app/settings/OpenOrganizationSettings', {}, () =>
	Effect.sync(() => openCloudUrl(getOrgSettingsUrl())).pipe(Effect.as(Component.noop)),
)

/**
 * One settings row: label and description on the left, the control on the right (stacked on narrow viewports).
 * `children` is the control; omit it for informational rows.
 */
const SettingRow = <Msg, C extends View.Children<Msg> = readonly []>(
	h: Html.H<Msg>,
	input: {
		readonly htmlFor?: string | undefined
		readonly label: string
		readonly description: string
		readonly children?: C | undefined
	},
) =>
	h.div
		.class('flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6')
		.children(
			h.div
				.class('min-w-0 space-y-1')
				.children(
					input.htmlFor === undefined
						? Label(h, { class: 'text-sm font-medium' }).children(input.label)
						: Label(h, { class: 'text-sm font-medium' }).attr('for', input.htmlFor).children(input.label),
					h.p.class('text-sm text-muted-foreground').children(input.description),
				),
			input.children === undefined
				? undefined
				: h.div.class('flex items-center sm:shrink-0').children(input.children),
		)

const SectionHeading = <Msg>(h: Html.H<Msg>, text: string) =>
	h.h2.class('border-b pb-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground').children(text)

const ExperimentsSettingsSectionDef = Html.component({
	name: 'ExperimentsSettingsSection',
	model: Schema.Struct({
		settings: ExperimentsSettings,
		isAdmin: Schema.Boolean,
		latestRequest: Schema.Number,
		pending: Schema.Boolean,
	}),
	message: ExperimentsSettingsSectionMessage,
})

// The experiments page. `ExperimentsSettingsSection(h, { props: {} })`.
export const ExperimentsSettingsSection = ExperimentsSettingsSectionDef.make({
	init: () => ({
		settings: selectSettings(useSettingsStore.getState()),
		isAdmin: hasBridge(AuthBridge) && isAdminOf(readBridge(AuthBridge)),
		latestRequest: 0,
		pending: false,
	}),
	update: {
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedAdmin: ($, { isAdmin }) => $.evolve({ isAdmin }),
		// Projects V2 only turns on: the server ignores `false`, and the switch locks once checked.
		ToggledSetting: ($, { flag, checked }) =>
			flag === 'projectsV2Enabled' && !checked
				? $.model
				: $.evolve({ latestRequest: (n) => n + 1, pending: true }).run(
						UpdateUserSettings.make({ id: $.model.latestRequest + 1, flag, checked }),
					),
		ClickedOpenOrganizationSettings: ($) => $.run(OpenOrganizationSettings.make({})),
		SucceededUpdateUserSettings: ($, { id }) =>
			id === $.model.latestRequest ? $.evolve({ pending: false }) : $.model,
		FailedUpdateUserSettings: ($, { id }) =>
			id === $.model.latestRequest ? $.evolve({ pending: false }) : $.model,
	},
	subscriptions: () => [
		Subscription.make(
			'settings',
			zustandStream(useSettingsStore, selectSettings).pipe(
				Stream.changesWith(sameSettings),
				Stream.map((settings) => ExperimentsSettingsSectionMessage.ChangedSettings({ settings })),
			),
		),
		Subscription.make(
			'admin',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => ExperimentsSettingsSectionMessage.ChangedAdmin({ isAdmin: isAdminOf(auth) })),
			),
		),
	],
	view: (h, { settings, isAdmin, pending }) => {
		const toggle = (flag: SettingFlag) => (checked: boolean) =>
			ExperimentsSettingsSectionMessage.ToggledSetting({ flag, checked })
		const experimentRow = (input: {
			readonly flag: (typeof EXPERIMENT_FLAGS)[number]
			readonly label: string
			readonly description: string
			readonly htmlFor?: string | undefined
		}) =>
			SettingRow(h, {
				htmlFor: input.htmlFor,
				label: input.label,
				description: input.description,
				children: [
					Switch(h, { checked: settings[input.flag], onCheckedChange: toggle(input.flag) }).attrs({
						id: input.htmlFor,
					}),
				],
			})

		return h.div.class('max-w-3xl space-y-6').children(
			isAdmin
				? SettingRow(h, {
						label: 'Organization Settings',
						description: 'Open riptide-cloud to see Organization Settings',
						children: [
							Tooltip(h, {
								key: 'organization-settings',
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										Button(h, { variant: 'outline', size: 'sm' }).on(
											'click',
											ExperimentsSettingsSectionMessage.ClickedOpenOrganizationSettings(),
										),
									).children(
										'Settings',
										TooltipContent(h, tooltip, {
											children: [`Opens browser window to ${getOrgSettingsUrl() ?? ''}`],
										}),
									),
							}),
						],
					})
				: undefined,
			SectionHeading(h, 'GA'),
			SettingRow(h, {
				label: 'HumanLayer Library Researcher',
				description:
					'HumanLayer-managed context-efficient dependency & library search tool that delegates to a cloud-based agentic workflow.',
				children: [
					Tooltip(h, {
						key: 'library-researcher',
						props: {},
						view: (tooltip) =>
							TooltipDivTrigger(tooltip, h.div).children(
								Switch(h, {
									checked: settings.experimentalSubagentsEnabled,
									onCheckedChange: toggle('experimentalSubagentsEnabled'),
									disabled: !settings.orgSubagentsEnabled || pending,
								}),
								settings.orgSubagentsEnabled
									? undefined
									: TooltipContent(h, tooltip, {
											children: ['Your organization has disabled this feature'],
										}),
							),
					}),
				],
			}),
			SettingRow(h, {
				label: 'Faster Research Subagents',
				description:
					'Use a faster, lighter model (Haiku) for research subagents (codebase-analyzer, codebase-locator, codebase-pattern-finder). May reduce cost and latency for research tasks.',
				children: [
					Tooltip(h, {
						key: 'faster-research-subagents',
						props: {},
						view: (tooltip) =>
							TooltipDivTrigger(tooltip, h.div).children(
								Switch(h, {
									checked: settings.haikuResearchSubagentsEnabled,
									onCheckedChange: toggle('haikuResearchSubagentsEnabled'),
									disabled: !settings.orgHaikuResearchSubagentsEnabled || pending,
								}),
								settings.orgHaikuResearchSubagentsEnabled
									? undefined
									: TooltipContent(h, tooltip, {
											children: ['Your organization has disabled this feature'],
										}),
							),
					}),
				],
			}),
			experimentRow({
				flag: 'daemonDrivenWorkspaceSetupEnabled',
				label: 'Daemon-Driven Workspace Setup',
				description:
					'Run repository setup in the daemon after task creation instead of running it from the task form.',
			}),
			experimentRow({
				flag: 'diffViewerEnabled',
				label: 'Collaborative Diff Viewer',
				description:
					'Collaborative diff viewer for tasks that use the "Now" choice for "Worktrees" on the "New Task" page.',
			}),
			experimentRow({
				flag: 'agentCommandDiscoveryEnabled',
				label: 'Discovered slash commands',
				description:
					'List the slash commands and skills the agent offers on the selected host in the composer menu. When off, the menu shows the built-in list.',
			}),
			SectionHeading(h, 'Beta'),
			experimentRow({
				flag: 'thinkingVerbsDisabled',
				label: 'Disable Thinking Verbs',
				description: 'Show a plain "Thinking" in the session loader instead of the rotating verb list.',
			}),
			SectionHeading(h, 'Alpha'),
			MinimalistUiSetting(h, { props: {} }),
			SettingRow(h, {
				htmlFor: 'projects-v2-enabled',
				label: 'Projects and workspaces',
				description:
					"Use projects and workspaces to organize your tasks. Once on, it can't be turned off in this organization.",
				children: [
					Switch(h, {
						checked: settings.projectsV2Enabled,
						onCheckedChange: toggle('projectsV2Enabled'),
						disabled: settings.projectsV2Enabled || pending,
					}).attr('id', 'projects-v2-enabled'),
				],
			}),
			experimentRow({
				flag: 'scratchPadEnabled',
				label: 'Local Scratch Pad',
				description: 'Show a task-scoped notes tab in task and session sidebars. Notes stay on this device.',
			}),
			experimentRow({
				flag: 'githubPrPanelEnabled',
				htmlFor: 'github-pr-panel-enabled',
				label: 'GitHub PR Panel',
				description: 'Show a GitHub tab in the session sidebar with the pull request for the branch.',
			}),
			experimentRow({
				flag: 'useFoldCodingAgent',
				label: 'Use Fold Coding Agent',
				description:
					'Run newly created Codex sessions with Fold instead of CodeLayer. Existing sessions keep their backend.',
			}),
			experimentRow({
				flag: 'claudeInAppSignInEnabled',
				htmlFor: 'claude-in-app-sign-in-enabled',
				label: 'Claude sign-in from the app',
				description: 'Sign in to Claude from the app instead of the terminal.',
			}),
			experimentRow({
				flag: 'codexInAppSignInEnabled',
				htmlFor: 'codex-in-app-sign-in-enabled',
				label: 'Codex sign-in from the app',
				description: 'Sign in to Codex from the app instead of the terminal.',
			}),
			experimentRow({
				flag: 'hostStatsEnabled',
				htmlFor: 'host-stats-enabled',
				label: 'Host load',
				description:
					'Show cpu, memory, load, disk and the busiest processes for each host in the host picker, the session header and Hosts settings.',
			}),
			experimentRow({
				flag: 'roundedCornersEnabled',
				label: 'Rounded Corners',
				description: 'Use a small border radius throughout the app.',
			}),
		)
	},
})

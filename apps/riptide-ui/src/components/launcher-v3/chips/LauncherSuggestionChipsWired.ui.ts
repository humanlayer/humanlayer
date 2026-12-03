import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Option, Schema, Stream } from 'effect'

import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useTaskFormV3SuggestionsStore } from '@/hooks/stores/taskFormV3SuggestionsStore'
import type { ConnectableIntegration } from '@/hooks/useConnectIntegrationAction'
import { connectIntegration } from '@/hooks/useConnectIntegrationAction.ui'
import {
	ensureRememberedRepositoryKey,
	githubConnectionIds,
	githubConnectionsStream,
	githubRepositoriesStream,
	githubRepositoryOptions,
	usableGitHubConnections,
	type GitHubConnectionsResult,
	type GitHubRepositoriesResult,
} from '@/hooks/useGitHubIssuePreviewSource.ui'

import { type LauncherSuggestionChip, LauncherSuggestionChips } from './LauncherSuggestionChips.ui'

export const CONNECT_CHIP_IDS = ['connect-linear', 'connect-github', 'connect-jira'] as const
const ConnectChipId = Schema.Literals(CONNECT_CHIP_IDS)
const CONNECT_CHIP_INTEGRATIONS: Record<(typeof CONNECT_CHIP_IDS)[number], ConnectableIntegration> = {
	'connect-linear': 'linear',
	'connect-github': 'github',
	'connect-jira': 'jira',
}

export const LauncherSuggestionChipsWiredProps = Schema.Struct({
	disabled: Schema.optional(Schema.Boolean),
})

const Settings = Schema.Struct({
	linearConfigured: Schema.Boolean,
	jiraConfigured: Schema.Boolean,
	githubConfigured: Schema.Boolean,
	linearEnabled: Schema.Boolean,
	linearNeedsReauth: Schema.Boolean,
	jiraEnabled: Schema.Boolean,
	jiraNeedsReauth: Schema.Boolean,
})

// The connections are null until their Subscription delivered a result, which the chips treat as still loading.
export const LauncherSuggestionChipsWiredModel = Schema.Struct({
	settings: Settings,
	dismissedSuggestionIds: Schema.Array(Schema.String),
	connections: Schema.NullOr(opaque<GitHubConnectionsResult>()),
	repositoryResults: opaque<ReadonlyArray<GitHubRepositoriesResult>>(),
})

export const LauncherSuggestionChipsWiredMessage = UiSchema.TaggedEnum({
	ChangedSettings: { settings: Settings },
	ChangedDismissedSuggestions: { ids: Schema.Array(Schema.String) },
	ChangedGitHubConnections: { result: opaque<GitHubConnectionsResult>() },
	ChangedGitHubRepositories: { results: opaque<ReadonlyArray<GitHubRepositoriesResult>>() },
	ClickedSuggestionChip: { chipId: Schema.String },
	ClickedDismissSuggestionChip: { chipId: Schema.String },
})

const settingsOf = (state: ReturnType<typeof useSettingsStore.getState>) => ({
	linearConfigured: state.linearConfigured,
	jiraConfigured: state.jiraConfigured,
	githubConfigured: state.githubConfigured,
	linearEnabled: state.linearEnabled,
	linearNeedsReauth: state.linearNeedsReauth,
	jiraEnabled: state.jiraEnabled,
	jiraNeedsReauth: state.jiraNeedsReauth,
})

export const ConnectChipIntegration = Command.make(
	'app/launcherV3/ConnectChipIntegration',
	{ args: { integration: Schema.Literals(['linear', 'github', 'jira']) } },
	({ integration }) => connectIntegration(integration).pipe(Effect.as(Component.noop)),
)

export const DismissSuggestionChip = Command.make(
	'app/launcherV3/DismissSuggestionChip',
	{ args: { chipId: Schema.String } },
	({ chipId }) =>
		Effect.sync(() => {
			useTaskFormV3SuggestionsStore.getState().dismissSuggestion(chipId)
			return Component.noop
		}),
)

// What `useLocalStorage` did on mount in the GitHub source hook.
export const EnsureRememberedRepositoryKey = Command.make('app/launcherV3/EnsureRememberedRepositoryKey', {}, () =>
	ensureRememberedRepositoryKey.pipe(Effect.as(Component.noop)),
)

/**
 * `LauncherSuggestionChipsWired(h, { props: { disabled? } })`: the connect chips for integrations that are not set up,
 * minus the ones the user dismissed. Reads the settings and suggestions stores and the GitHub connection queries.
 */
export const LauncherSuggestionChipsWired = Html.component({
	name: 'LauncherSuggestionChipsWired',
	props: LauncherSuggestionChipsWiredProps,
	model: LauncherSuggestionChipsWiredModel,
	message: LauncherSuggestionChipsWiredMessage,
}).make({
	init: ($) =>
		$.set({
			settings: settingsOf(useSettingsStore.getState()),
			dismissedSuggestionIds: useTaskFormV3SuggestionsStore.getState().dismissedSuggestionIds,
			connections: null,
			repositoryResults: [],
		}).run(EnsureRememberedRepositoryKey.make()),
	update: {
		ChangedSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedDismissedSuggestions: ($, { ids }) => $.evolve({ dismissedSuggestionIds: ids }),
		ChangedGitHubConnections: ($, { result }) => $.evolve({ connections: result }),
		ChangedGitHubRepositories: ($, { results }) => $.evolve({ repositoryResults: results }),
		ClickedSuggestionChip: ($, { chipId }) => {
			const connectChipId = Option.getOrUndefined(Schema.decodeUnknownOption(ConnectChipId)(chipId))
			return connectChipId === undefined
				? $.model
				: $.run(ConnectChipIntegration.make({ integration: CONNECT_CHIP_INTEGRATIONS[connectChipId] }))
		},
		ClickedDismissSuggestionChip: ($, { chipId }) => $.run(DismissSuggestionChip.make({ chipId })),
	},
	subscriptions: ($) => {
		const usableConnections = $.model.connections === null ? [] : usableGitHubConnections($.model.connections)
		// Without GitHub keys on this deployment nothing can answer, so no query runs.
		const githubEnabled = $.model.settings.githubConfigured
		return [
			Subscription.make(
				'settings',
				zustandStream(useSettingsStore).pipe(
					Stream.map((state) =>
						LauncherSuggestionChipsWiredMessage.ChangedSettings({ settings: settingsOf(state) }),
					),
				),
			),
			Subscription.make(
				'dismissed-suggestions',
				zustandStream(useTaskFormV3SuggestionsStore, (state) => state.dismissedSuggestionIds).pipe(
					Stream.map((ids) => LauncherSuggestionChipsWiredMessage.ChangedDismissedSuggestions({ ids })),
				),
			),
			Subscription.make('github-connections', [githubEnabled], ([enabled]) =>
				githubConnectionsStream(enabled).pipe(
					Stream.map((result) => LauncherSuggestionChipsWiredMessage.ChangedGitHubConnections({ result })),
				),
			),
			Subscription.make(
				'github-repositories',
				[githubConnectionIds(usableConnections), githubEnabled],
				([connectionIds, enabled]) =>
					githubRepositoriesStream(connectionIds, enabled).pipe(
						Stream.map((results) =>
							LauncherSuggestionChipsWiredMessage.ChangedGitHubRepositories({ results }),
						),
					),
			),
		]
	},
	view: (h, model) => {
		const {
			linearConfigured,
			linearEnabled,
			linearNeedsReauth,
			jiraConfigured,
			jiraEnabled,
			jiraNeedsReauth,
			githubConfigured,
		} = model.settings
		const { connections, repositoryResults } = model
		// Integrations this deployment has no keys for get no chip: connecting them cannot work.
		const availableChips: LauncherSuggestionChip[] = []
		if (linearConfigured && (linearNeedsReauth || !linearEnabled)) {
			availableChips.push({
				id: 'connect-linear',
				label: linearNeedsReauth ? 'Reconnect Linear' : 'Connect Linear',
				kind: 'integration',
			})
		}
		if (connections !== null) {
			const usableConnections = usableGitHubConnections(connections)
			const { selectableRepositories } = githubRepositoryOptions(usableConnections, repositoryResults)
			// Results for the usable connections arrive a tick after the connections do: React's `useQueries` was loading then.
			const isLoadingRepositories =
				connections.isLoading ||
				repositoryResults.length !== usableConnections.length ||
				repositoryResults.some((query) => query.isLoading)
			const isEnabled =
				githubConfigured && connections.data?.enabled === true && selectableRepositories.length > 0
			if (githubConfigured && !isLoadingRepositories && !isEnabled) {
				availableChips.push({ id: 'connect-github', label: 'Connect GitHub', kind: 'integration' })
			}
		}
		if (jiraConfigured && (jiraNeedsReauth || !jiraEnabled)) {
			availableChips.push({
				id: 'connect-jira',
				label: jiraNeedsReauth ? 'Reconnect Jira' : 'Connect Jira',
				kind: 'integration',
			})
		}

		const dismissedSuggestions = new Set(model.dismissedSuggestionIds)
		const chips = availableChips.filter((chip) => !dismissedSuggestions.has(chip.id))

		return (
			LauncherSuggestionChips(h, {
				chips,
				disabled: h.props.disabled,
				onSelectChip: (chipId) => LauncherSuggestionChipsWiredMessage.ClickedSuggestionChip({ chipId }),
				onDismissChip: (chipId) => LauncherSuggestionChipsWiredMessage.ClickedDismissSuggestionChip({ chipId }),
			}) ?? h.text('')
		)
	},
})

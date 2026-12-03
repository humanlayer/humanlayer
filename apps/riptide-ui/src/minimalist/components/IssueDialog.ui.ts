import { Command, Component, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import {
	changeGitHubIssueInput,
	debouncedIssueInputStream,
	ensureRememberedRepositoryKey,
	type GitHubConnectionsResult,
	type GitHubIssuePreviewResult,
	type GitHubRepositoriesResult,
	githubConfiguredStream,
	githubConnectionIds,
	githubConnectionsStream,
	githubIssuePreviewRequest,
	githubIssuePreviewStream,
	githubIssuePreviewSummary,
	githubRepositoriesStream,
	githubRepositoryOptions,
	rememberedRepositoryKeyStream,
	rememberRepositoryKey,
	repositoryKeyOf,
	selectedGitHubRepository,
	usableGitHubConnections,
} from '@/hooks/useGitHubIssuePreviewSource.ui'
import { deriveTicketAutoFetch } from '@/hooks/useTicketAutoFetch'
import { ticketAutoFetchStream } from '@/hooks/useTicketAutoFetch.ui'
import { PROVIDER_NAMES, type Preview, type Ticket, type TicketProvider } from '@/minimalist/lib/tickets.ui'
import {
	githubTicketPreviewOf,
	ticketPreviewFetchKeys,
	ticketPreviewOf,
	type TicketFetched,
} from '@/minimalist/lib/tickets.ui'

import { Dialog } from './Dialog.ui'

const DEBOUNCE = '300 millis'

// What the ticket queries read before either has answered: nothing fetched, no error.
const IDLE_QUERY = { data: undefined, error: null, isFetching: false }
const IDLE_TICKET_FETCH: TicketFetched = deriveTicketAutoFetch({
	watchedMode: 'inline',
	trimmedJiraId: '',
	linearMetadata: IDLE_QUERY,
	jiraIssue: IDLE_QUERY,
})
// What the GitHub queries read before they have answered: the connections are loading, no preview was asked.
const PENDING_CONNECTIONS = { data: undefined, isLoading: true }
const IDLE_PREVIEW = { data: undefined, isFetching: false, error: null }

export const IssueDialogEvents = UiSchema.TaggedEnum({
	// `onAttach(ticket)` and then `onClose()`.
	Attached: { ticket: opaque<Ticket>() },
	RequestedClose: {},
})

const placeholderOf = (provider: TicketProvider): string => {
	if (provider === 'github') {
		return 'Issue number or a github.com link'
	}
	return provider === 'linear' ? 'ENG-123 or a linear.app link' : 'ABC-123 or a Jira link'
}

/**
 * The dialog around the field: the title, the field, the issue it found and Cancel and Attach. `extra` is anything
 * the lookup needs before the ID, such as GitHub's repository.
 */
const IssueForm = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly provider: TicketProvider
		readonly value: string
		readonly preview: Preview
		readonly onChange: (value: string) => Msg
		readonly onSubmit: Msg
		readonly onClose: Msg
		readonly extra: ReadonlyArray<View.Content<Msg>>
	},
) => {
	const { preview, value } = input
	const name = PROVIDER_NAMES[input.provider]
	return Dialog(h, {
		title: `Start from a ${name} issue`,
		description: 'The agent reads the issue when the task starts.',
		onClose: input.onClose,
		onSubmit: input.onSubmit,
		children: [
			...input.extra,
			h.input
				.attrs({ 'aria-label': `${name} issue ID or link`, placeholder: placeholderOf(input.provider) })
				.value(value)
				.on('input', ({ value: next }) => input.onChange(next)),
			h.div
				.class(preview.error ? 'issue-preview error' : 'issue-preview')
				.attrs({ 'aria-live': 'polite' })
				.children(
					preview.ticket?.name ?? preview.error ?? (preview.loading && value.trim() ? 'Looking up…' : null),
				),
			h.div
				.class('dialog-actions')
				.children(
					h.button.attrs({ type: 'button' }).class('btn').on('click', input.onClose).children('Cancel'),
					h.button
						.attrs({ type: 'submit' })
						.class('btn primary')
						.disabled(!preview.ticket)
						.children('Attach'),
				),
		],
	})
}

const TrackerProvider = Schema.Literals(['linear', 'jira'])

const TrackerMessage = UiSchema.TaggedEnum({
	UpdatedValue: { value: Schema.String },
	DebouncedValue: { value: Schema.String },
	ChangedFetched: { fetched: opaque<TicketFetched>() },
	SubmittedForm: {},
	RequestedCloseForm: {},
})

type TrackerModel = { readonly value: string; readonly debounced: string; readonly fetched: TicketFetched }

const trackerPreviewOf = (provider: 'linear' | 'jira', model: TrackerModel): Preview =>
	ticketPreviewOf({ provider, input: model.value, debounced: model.debounced, fetched: model.fetched })

/** A Linear or Jira issue by ID or link, looked up as you type. */
const TrackerIssueDialog = Html.component({
	name: 'TrackerIssueDialog',
	props: Schema.Struct({ provider: TrackerProvider }),
	model: Schema.Struct({ value: Schema.String, debounced: Schema.String, fetched: opaque<TicketFetched>() }),
	message: TrackerMessage,
	events: IssueDialogEvents,
}).make({
	init: () => ({ value: '', debounced: '', fetched: IDLE_TICKET_FETCH }),
	update: {
		UpdatedValue: ($, { value }) => $.evolve({ value }),
		DebouncedValue: ($, { value }) => $.evolve({ debounced: value }),
		ChangedFetched: ($, { fetched }) => $.evolve({ fetched }),
		SubmittedForm: ($) => {
			const { ticket } = trackerPreviewOf($.props.provider, $.model)
			return ticket ? $.emit(IssueDialogEvents.Attached({ ticket })) : $.model
		},
		RequestedCloseForm: ($) => $.emit(IssueDialogEvents.RequestedClose()),
	},
	subscriptions: ({ props, model }) => {
		const keys = ticketPreviewFetchKeys(props.provider, model.debounced)
		return [
			Subscription.make('debounced-value', [model.value], ([value]) =>
				Stream.fromEffect(Effect.sleep(DEBOUNCE).pipe(Effect.as(TrackerMessage.DebouncedValue({ value })))),
			),
			Subscription.make(
				'ticket',
				[keys.watchedMode, keys.debouncedTicketId, keys.debouncedJiraTicketId],
				([watchedMode, debouncedTicketId, debouncedJiraTicketId]) =>
					ticketAutoFetchStream({ watchedMode, debouncedTicketId, debouncedJiraTicketId }).pipe(
						Stream.map((fetched) => TrackerMessage.ChangedFetched({ fetched })),
					),
			),
		]
	},
	view: (h, model) => {
		const { provider } = h.props
		return IssueForm(h, {
			provider,
			value: model.value,
			preview: trackerPreviewOf(provider, model),
			onChange: (value) => TrackerMessage.UpdatedValue({ value }),
			onSubmit: TrackerMessage.SubmittedForm(),
			onClose: TrackerMessage.RequestedCloseForm(),
			extra: [],
		})
	},
})

const GitHubMessage = UiSchema.TaggedEnum({
	ChangedConfigured: { configured: Schema.Boolean },
	ChangedConnections: { result: opaque<GitHubConnectionsResult>() },
	ChangedRepositories: { results: opaque<ReadonlyArray<GitHubRepositoriesResult>>() },
	ChangedPreview: { result: opaque<GitHubIssuePreviewResult>() },
	DebouncedIssueInput: { value: Schema.String },
	ChangedRememberedKey: { key: Schema.NullOr(Schema.String) },
	UpdatedValue: { value: Schema.String },
	PickedRepository: { key: Schema.String },
	SubmittedForm: {},
	RequestedCloseForm: {},
})

const GitHubModel = Schema.Struct({
	value: Schema.String,
	// The settings store's `githubConfigured`: without GitHub keys on this deployment no GitHub query runs.
	configured: Schema.Boolean,
	// What `useGitHubIssuePreviewSource` kept: the connections are null until their Subscription answered.
	connections: Schema.NullOr(opaque<GitHubConnectionsResult>()),
	repositoryResults: opaque<ReadonlyArray<GitHubRepositoriesResult>>(),
	preview: Schema.NullOr(opaque<GitHubIssuePreviewResult>()),
	debouncedIssueInput: Schema.String,
	rememberedRepositoryKey: Schema.NullOr(Schema.String),
	selectedRepositoryKey: Schema.NullOr(Schema.String),
})

type GitHubModelType = typeof GitHubModel.Type

const EnsureRememberedKey = Command.make('app/minimalist/EnsureIssueRepositoryKey', {}, () =>
	ensureRememberedRepositoryKey.pipe(Effect.as(Component.noop)),
)

const RememberKey = Command.make(
	'app/minimalist/RememberIssueRepositoryKey',
	{ args: { key: Schema.String } },
	({ key }) => rememberRepositoryKey(key).pipe(Effect.as(Component.noop)),
)

// What `useGitHubIssuePreviewSource({ enabled: true, ... })` returned, and `useGitHubTicketPreview` made of it.
const githubOf = (model: GitHubModelType, projectRepository: string | null) => {
	const connections = model.connections ?? PENDING_CONNECTIONS
	const usableConnections = usableGitHubConnections(connections)
	const { repositories, selectableRepositories } = githubRepositoryOptions(usableConnections, model.repositoryResults)
	const summary = githubIssuePreviewSummary({
		issueInput: model.value,
		isConfigured: model.configured,
		connections,
		repositoryResults: model.repositoryResults,
		preview: model.preview ?? IDLE_PREVIEW,
		usableConnections,
		selectableRepositories,
	})
	const selectedRepository = selectedGitHubRepository({
		selectableRepositories,
		selectedRepositoryKey: model.selectedRepositoryKey,
		rememberedRepositoryKey: model.rememberedRepositoryKey,
		preferredRepositoryFullName: projectRepository,
	})
	const { preview, ...shown } = githubTicketPreviewOf({
		source: {
			preview: summary.preview,
			selectedRepository,
			repositories,
			// Results for the usable connections arrive a tick after the connections do: React's `useQueries` was loading then.
			isLoadingRepositories:
				summary.isLoadingRepositories || model.repositoryResults.length !== usableConnections.length,
			isFetchingPreview: summary.isFetchingPreview,
			disabledReason: summary.disabledReason,
			inputError: summary.inputError,
		},
		input: model.value,
		settled: model.debouncedIssueInput === model.value,
	})
	return { preview, ...shown, selectableRepositories }
}

/** A GitHub issue by number in the chosen repository, or by link. A pasted link brings its own, otherwise the project's is first. */
const GitHubIssueDialog = Html.component({
	name: 'GitHubIssueDialog',
	props: Schema.Struct({ projectRepository: Schema.NullOr(Schema.String) }),
	model: GitHubModel,
	message: GitHubMessage,
	events: IssueDialogEvents,
}).make({
	init: ($) =>
		$.set({
			value: '',
			configured: useSettingsStore.getState().githubConfigured,
			connections: null,
			repositoryResults: [],
			preview: null,
			debouncedIssueInput: '',
			rememberedRepositoryKey: null,
			selectedRepositoryKey: null,
		}).run(EnsureRememberedKey.make()),
	update: {
		ChangedConfigured: ($, { configured }) => $.evolve({ configured }),
		ChangedConnections: ($, { result }) => $.evolve({ connections: result }),
		ChangedRepositories: ($, { results }) => $.evolve({ repositoryResults: results }),
		ChangedPreview: ($, { result }) => $.evolve({ preview: result }),
		DebouncedIssueInput: ($, { value }) => $.evolve({ debouncedIssueInput: value }),
		ChangedRememberedKey: ($, { key }) => $.evolve({ rememberedRepositoryKey: key }),
		UpdatedValue: ($, { value }) => {
			const change = changeGitHubIssueInput(
				value,
				githubOf($.model, $.props.projectRepository).selectableRepositories,
			)
			if (change.repository === null) {
				return $.evolve({ value: change.issueInput })
			}
			const key = repositoryKeyOf(change.repository)
			return $.evolve({ value: change.issueInput, selectedRepositoryKey: key }).run(RememberKey.make({ key }))
		},
		PickedRepository: ($, { key }) => $.evolve({ selectedRepositoryKey: key }).run(RememberKey.make({ key })),
		SubmittedForm: ($) => {
			const { ticket } = githubOf($.model, $.props.projectRepository).preview
			return ticket ? $.emit(IssueDialogEvents.Attached({ ticket })) : $.model
		},
		RequestedCloseForm: ($) => $.emit(IssueDialogEvents.RequestedClose()),
	},
	subscriptions: ({ props, model }) => {
		const usableConnections = model.connections === null ? [] : usableGitHubConnections(model.connections)
		const request = githubIssuePreviewRequest({
			enabled: model.configured,
			selectedRepository: githubOf(model, props.projectRepository).repository,
			debouncedIssueInput: model.debouncedIssueInput,
		})
		return [
			Subscription.make(
				'github-configured',
				githubConfiguredStream().pipe(
					Stream.map((configured) => GitHubMessage.ChangedConfigured({ configured })),
				),
			),
			Subscription.make('github-connections', [model.configured], ([enabled]) =>
				githubConnectionsStream(enabled).pipe(
					Stream.map((result) => GitHubMessage.ChangedConnections({ result })),
				),
			),
			Subscription.make(
				'github-repositories',
				[githubConnectionIds(usableConnections), model.configured],
				([connectionIds, enabled]) =>
					githubRepositoriesStream(connectionIds, enabled).pipe(
						Stream.map((results) => GitHubMessage.ChangedRepositories({ results })),
					),
			),
			Subscription.make(
				'github-preview',
				[request.enabled, request.connectionId, request.repositoryId, request.issueInput],
				([enabled, connectionId, repositoryId, issueInput]) =>
					githubIssuePreviewStream({ enabled, connectionId, repositoryId, issueInput }).pipe(
						Stream.map((result) => GitHubMessage.ChangedPreview({ result })),
					),
			),
			Subscription.make('debounced-issue-input', [model.value], ([issueInput]) =>
				debouncedIssueInputStream(issueInput).pipe(
					Stream.map((value) => GitHubMessage.DebouncedIssueInput({ value })),
				),
			),
			Subscription.make(
				'remembered-repository-key',
				rememberedRepositoryKeyStream().pipe(Stream.map((key) => GitHubMessage.ChangedRememberedKey({ key }))),
			),
		]
	},
	view: (h, model) => {
		const github = githubOf(model, h.props.projectRepository)
		const { repository, repositories } = github
		const key = (option: GitHubRepositoryOption) => repositoryKeyOf(option)
		return IssueForm(h, {
			provider: 'github',
			value: model.value,
			preview: github.preview,
			onChange: (value) => GitHubMessage.UpdatedValue({ value }),
			onSubmit: GitHubMessage.SubmittedForm(),
			onClose: GitHubMessage.RequestedCloseForm(),
			extra:
				repositories.length > 1 && repository
					? [
							h.select
								.attrs({ 'aria-label': 'Repository' })
								.class('select repo-select')
								.value(key(repository))
								.on('change', ({ value }) => GitHubMessage.PickedRepository({ key: value }))
								.children(
									repositories.map((option) =>
										h.option
											.key(key(option))
											.attrs({ value: key(option) })
											.children(option.fullName),
									),
								),
						]
					: [],
		})
	},
})

export const IssueDialogProps = Schema.Struct({
	provider: Schema.Literals(['linear', 'github', 'jira']),
	/** `owner/name` of the project's repository, which GitHub lookups start in. */
	projectRepository: Schema.NullOr(Schema.String),
})
export type IssueDialogProps = typeof IssueDialogProps.Type

const IssueDialogMessage = UiSchema.TaggedEnum({
	AttachedTicket: { ticket: opaque<Ticket>() },
	RequestedCloseDialog: {},
})

/**
 * Asks for an issue ID or link and shows the issue's title before you attach it. Draw it only while it is open:
 *   IssueDialog(h, { props: { provider, projectRepository }, onEmit: { Attached: ({ ticket }) => ..., RequestedClose: () => ... } })
 * `Attached` comes first and the caller then closes it.
 */
export const IssueDialog = Html.component({
	name: 'IssueDialog',
	props: IssueDialogProps,
	model: Schema.Struct({}),
	message: IssueDialogMessage,
	events: IssueDialogEvents,
}).make({
	init: () => ({}),
	update: {
		AttachedTicket: ($, { ticket }) => $.emit(IssueDialogEvents.Attached({ ticket })),
		RequestedCloseDialog: ($) => $.emit(IssueDialogEvents.RequestedClose()),
	},
	view: (h) => {
		const { provider, projectRepository } = h.props
		const onEmit = {
			Attached: ({ ticket }: { readonly ticket: Ticket }) => IssueDialogMessage.AttachedTicket({ ticket }),
			RequestedClose: () => IssueDialogMessage.RequestedCloseDialog(),
		}
		return provider === 'github'
			? GitHubIssueDialog(h, { props: { projectRepository }, onEmit })
			: TrackerIssueDialog(h, { props: { provider }, onEmit })
	},
})

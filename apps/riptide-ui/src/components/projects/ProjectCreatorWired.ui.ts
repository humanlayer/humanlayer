import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ProjectV2 } from '@humanlayer/riptide-api-contract/api/projects-v2/schemas'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { ApiBridge } from '@/effect-ui/bridge-keys'
import { apiQueryStream, mutate, queryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { invalidateProjectsV2 } from '@/queries/projects-v2'

import { ProjectCreator, ProjectCreatorEvents, type ProjectCreatorSubmission } from './ProjectCreator.ui'
import type { ProjectGitHubRepository } from './ProjectRepositoryPicker.ui'

type GitHubApi = RiptideApiOutputs['integrations']['github']
type ConnectionsResult = QueryObserverResult<GitHubApi['listConnections']>
type RepositoriesResult = QueryObserverResult<GitHubApi['listRepositories']>

const RepositoriesOfConnection = Schema.Struct({
	connectionId: Schema.String,
	result: opaque<RepositoriesResult>(),
})
type RepositoriesOfConnection = typeof RepositoriesOfConnection.Type

export const ProjectCreatorWiredProps = Schema.Struct({
	// Awaited after the project was created; a rejection shows the failure toast in the form and keeps it.
	onCreated: opaque<(project: ProjectV2) => void | Promise<void>>(),
	// `formRef.current.requestSubmit()`: the form submits each time this number grows.
	submitRequests: Schema.optional(Schema.Number),
})
type Props = typeof ProjectCreatorWiredProps.Type

const ProjectCreatorWiredMessage = UiSchema.TaggedEnum({
	ChangedConnections: { result: opaque<ConnectionsResult>() },
	ChangedRepositories: { repositories: Schema.Array(RepositoriesOfConnection) },
	RequestedCancelCreator: {},
	ChangedCreatorSubmitting: { submitting: Schema.Boolean },
})
const Msg = ProjectCreatorWiredMessage

// `create` of the React component: the mutation, the list invalidation, the success toast, then `onCreated`.
const createProject = (onCreated: Props['onCreated']) => async (submission: ProjectCreatorSubmission) => {
	const { project } = await Effect.runPromise(
		mutate(readApi().queryClient.projects.v2.create.mutationOptions(), submission),
	)
	await invalidateProjectsV2(readQueryClient())
	toast.success('Project created')
	await onCreated(project)
}

// Connections that can list repositories: active, signed in, and able to list.
const usableConnectionsOf = (result: ConnectionsResult | null) =>
	result?.data?.enabled === true
		? result.data.connections.filter(
				(connection) =>
					connection.status === 'active' &&
					!connection.needsReauth &&
					connection.capabilities.listRepositories,
			)
		: []

// `useQueries` over the usable connections: one result per connection id, in the order of the ids.
const repositoriesStream = (key: string): Stream.Stream<ReadonlyArray<RepositoriesOfConnection>> => {
	const ids = key === '' ? [] : key.split(',')
	return bridgeStream(ApiBridge).pipe(
		Stream.switchMap((api): Stream.Stream<ReadonlyArray<RepositoriesOfConnection>> => {
			if (ids.length === 0) {
				return Stream.make([])
			}
			return Stream.zipLatestAll(
				...ids.map((connectionId) =>
					queryStream(
						api.queryClient.integrations.github.listRepositories.queryOptions({
							input: { connectionId },
							context: { silent: true },
						}),
					),
				),
			).pipe(
				Stream.map((results) =>
					results.flatMap((result, index) => {
						const connectionId = ids[index]
						return connectionId === undefined ? [] : [{ connectionId, result }]
					}),
				),
			)
		}),
	)
}

// `useProjectGitHubRepositories()`, derived from what the two Subscriptions reported.
const githubOf = (connections: ConnectionsResult | null, repositories: ReadonlyArray<RepositoriesOfConnection>) => {
	const usable = usableConnectionsOf(connections)
	const resultOf = (connectionId: string) => repositories.find((entry) => entry.connectionId === connectionId)?.result
	const options = usable
		.flatMap((connection): ProjectGitHubRepository[] =>
			(resultOf(connection.id)?.data?.repositories ?? []).map((repository) => ({
				connectionId: connection.id,
				repositoryId: repository.id,
				fullName: repository.fullName,
				accountLogin: connection.accountLogin,
				private: repository.private,
				archived: repository.archived,
				defaultBranch: repository.defaultBranch,
			})),
		)
		.sort((left, right) => left.fullName.localeCompare(right.fullName))
	const results = usable.map((connection) => resultOf(connection.id))
	return {
		repositories: options,
		connected: usable.length > 0,
		// A connection whose query was not reported yet is loading, as a new query is in `useQueries`.
		loading: connections === null || connections.isLoading || results.some((result) => result?.isLoading !== false),
		error:
			connections?.isError === true || results.some((result) => result?.isError === true)
				? 'Could not load some GitHub repositories. Check the GitHub connection in cloud settings and try again.'
				: undefined,
	}
}

const ProjectCreatorWiredDef = Html.component({
	name: 'ProjectCreatorWired',
	props: ProjectCreatorWiredProps,
	model: Schema.Struct({
		// `useQuery(listConnections)`: null until the observer has reported, as the hook's first render had no data.
		connections: Schema.NullOr(opaque<ConnectionsResult>()),
		repositories: Schema.Array(RepositoriesOfConnection),
	}),
	message: ProjectCreatorWiredMessage,
	events: ProjectCreatorEvents,
	restore: false,
})

// `ProjectCreatorWired(h, { props: { onCreated, submitRequests? }, onEmit: { RequestedCancel, ChangedSubmitting: ({ submitting }) } })`.
// There is no `formRef`: bump `submitRequests` to submit the form. `repositoryPickerPortalContainer` has no counterpart: the popup is in the top layer.
export const ProjectCreatorWired = ProjectCreatorWiredDef.make({
	init: () => ({ connections: null, repositories: [] }),
	update: {
		ChangedConnections: ($, { result }) => $.evolve({ connections: result }),
		ChangedRepositories: ($, { repositories }) => $.evolve({ repositories }),
		RequestedCancelCreator: ($) => $.emit(ProjectCreatorEvents.RequestedCancel()),
		ChangedCreatorSubmitting: ($, { submitting }) => $.emit(ProjectCreatorEvents.ChangedSubmitting({ submitting })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'connections',
			apiQueryStream((api) =>
				api.queryClient.integrations.github.listConnections.queryOptions({
					input: {},
					context: { silent: true },
				}),
			).pipe(Stream.map((result) => Msg.ChangedConnections({ result }))),
		),
		Subscription.make(
			'repositories',
			[
				usableConnectionsOf(model.connections)
					.map((connection) => connection.id)
					.join(','),
			],
			([key]) =>
				repositoriesStream(key).pipe(Stream.map((repositories) => Msg.ChangedRepositories({ repositories }))),
		),
	],
	view: (h, model) => {
		const props: Props = h.props
		const github = githubOf(model.connections, model.repositories)
		return ProjectCreator(h, {
			props: {
				onCreate: createProject(props.onCreated),
				hasCancel: true,
				// The form is busy for the whole create through its own `submitting`, so the mutation's `isPending` adds nothing.
				pending: false,
				submitRequests: props.submitRequests,
				githubRepositories: github.repositories,
				githubRepositoriesLoading: github.loading,
				githubError: github.error,
				githubConnected: github.connected,
			},
			onEmit: {
				RequestedCancel: () => Msg.RequestedCancelCreator(),
				ChangedSubmitting: ({ submitting }) => Msg.ChangedCreatorSubmitting({ submitting }),
			},
		})
	},
})

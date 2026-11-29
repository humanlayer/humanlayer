import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { PullRequestScope } from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/ensure-stream'
import type {
	PullRequestMutation,
	PullRequestMutationType,
} from '@humanlayer/riptide-api-contract/api/integrations/github/pull-requests/mutate'
import {
	type CheckRowType,
	MergeMethod,
	type PullRequestMergeStateType,
	type PullRequestRowType,
} from '@humanlayer/streams/pr-status'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'

import { mutate, readApi } from '@/effect-ui/query.ui'
import { describeGitHubMutationError } from '@/lib/github-panel-error'

import { resolveMergeMethod } from './merge-row'
import { PullRequestMergeRow } from './PullRequestMergeRow.ui'

export const WiredPullRequestMergeRowProps = Schema.Struct({
	/** The session or task the panel is open for; the server writes only within it. */
	scope: opaque<PullRequestScope>(),
	repoFullName: Schema.String,
	branch: Schema.String,
	pullRequest: opaque<PullRequestRowType>(),
	merge: opaque<PullRequestMergeStateType>(),
	checks: opaque<CheckRowType[]>(),
})

const WiredPullRequestMergeRowMessage = UiSchema.TaggedEnum({
	PickedMethodMergeRow: { method: MergeMethod },
	RequestedMutationMergeRow: { mutation: opaque<PullRequestMutation>() },
	SucceededMutatePullRequest: {},
	FailedMutatePullRequest: { message: Schema.String },
})

// `useMutation(...mutate.mutationOptions({ context: { silent: true } }))` and its `mutate`.
const MutatePullRequest = Command.make(
	'app/github/MutatePullRequest',
	{
		args: {
			scope: opaque<PullRequestScope>(),
			repoFullName: Schema.String,
			branch: Schema.String,
			number: Schema.Number,
			mutation: opaque<PullRequestMutation>(),
		},
	},
	({ scope, repoFullName, branch, number, mutation }) =>
		mutate(
			readApi().queryClient.integrations.github.pullRequests.mutate.mutationOptions({
				context: { silent: true },
			}),
			{
				...scope,
				repoFullName,
				branch,
				number,
				mutation,
			},
		).pipe(
			Effect.match({
				onSuccess: () => WiredPullRequestMergeRowMessage.SucceededMutatePullRequest(),
				onFailure: (error) =>
					WiredPullRequestMergeRowMessage.FailedMutatePullRequest({
						message: describeGitHubMutationError(error),
					}),
			}),
		),
)

/**
 * The merge row on a live pull request: one mutation procedure behind every press. The server
 * writes GitHub's answer to the stream before it responds, so the row re-derives from the row
 * that arrives rather than from anything guessed here.
 */
export const WiredPullRequestMergeRow = Html.component({
	name: 'WiredPullRequestMergeRow',
	props: WiredPullRequestMergeRowProps,
	model: Schema.Struct({
		picked: Schema.NullOr(MergeMethod),
		busy: opaque<PullRequestMutationType | null>(),
		error: Schema.NullOr(Schema.String),
	}),
	message: WiredPullRequestMergeRowMessage,
}).make({
	init: () => ({ picked: null, busy: null, error: null }),
	update: {
		PickedMethodMergeRow: ($, { method }) => $.evolve({ picked: method }),
		RequestedMutationMergeRow: ($, { mutation }) =>
			$.evolve({ busy: mutation.type, error: null }).run(
				MutatePullRequest.make({
					scope: $.props.scope,
					repoFullName: $.props.repoFullName,
					branch: $.props.branch,
					number: $.props.pullRequest.number,
					mutation,
				}),
			),
		SucceededMutatePullRequest: ($) => $.evolve({ busy: null, error: null }),
		FailedMutatePullRequest: ($, { message }) => $.evolve({ busy: null, error: message }),
	},
	view: (h, model) => {
		const { pullRequest, merge, checks } = h.props
		return PullRequestMergeRow(h, {
			props: {
				pullRequest,
				merge,
				checks,
				method: resolveMergeMethod(merge, model.picked),
				busy: model.busy,
				error: model.error,
			},
			onEmit: {
				PickedMethod: ({ method }) => WiredPullRequestMergeRowMessage.PickedMethodMergeRow({ method }),
				RequestedMutation: ({ mutation }) =>
					WiredPullRequestMergeRowMessage.RequestedMutationMergeRow({ mutation }),
			},
		})
	},
})

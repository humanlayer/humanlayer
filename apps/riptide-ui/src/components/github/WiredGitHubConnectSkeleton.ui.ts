import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'

import { apiQueryStream } from '@/effect-ui/query.ui'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { connectIntegration } from '@/hooks/useConnectIntegrationAction.ui'

import { GitHubConnectSkeleton } from './GitHubConnectSkeleton.ui'

const WiredGitHubConnectSkeletonMessage = UiSchema.TaggedEnum({
	ChangedOrgName: { orgName: Schema.NullOr(Schema.String) },
	ClickedConnect: {},
})

// `useActiveOrganizationName()`: the organization the session belongs to, from the list the auth provider already holds.
const activeOrganizationNameStream = (): Stream.Stream<string | null> =>
	browserAuthStream().pipe(
		Stream.map((auth) => auth.organizationId ?? null),
		Stream.changes,
		Stream.switchMap((organizationId) =>
			apiQueryStream(({ queryClient }) =>
				queryClient.auth.user.organizations.list.queryOptions({
					context: { silent: true },
					enabled: !!organizationId,
					staleTime: 30_000,
				}),
			).pipe(
				Stream.map(
					(query) =>
						query.data?.organizations?.find((org) => org.organizationId === organizationId)
							?.organizationName ?? null,
				),
			),
		),
		Stream.changes,
	)

const ConnectGitHub = Command.make('app/github/ConnectGitHubFromSkeleton', {}, () =>
	connectIntegration('github').pipe(Effect.as(Component.noop)),
)

export const WiredGitHubConnectSkeleton = Html.component({
	name: 'WiredGitHubConnectSkeleton',
	props: Schema.Struct({ repoFullName: Schema.String, branch: Schema.String, isAdmin: Schema.Boolean }),
	model: Schema.Struct({ orgName: Schema.NullOr(Schema.String) }),
	message: WiredGitHubConnectSkeletonMessage,
}).make({
	init: () => ({ orgName: null }),
	update: {
		ChangedOrgName: ($, { orgName }) => $.evolve({ orgName }),
		ClickedConnect: ($) => $.run(ConnectGitHub.make({})),
	},
	view: (h, model) =>
		GitHubConnectSkeleton(h, {
			repoFullName: h.props.repoFullName,
			branch: h.props.branch,
			isAdmin: h.props.isAdmin,
			orgName: model.orgName,
			onConnect: WiredGitHubConnectSkeletonMessage.ClickedConnect(),
		}),
	subscriptions: () => [
		Subscription.make(
			'org-name',
			activeOrganizationNameStream().pipe(
				Stream.map((orgName) => WiredGitHubConnectSkeletonMessage.ChangedOrgName({ orgName })),
			),
		),
	],
})

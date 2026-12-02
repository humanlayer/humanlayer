import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isDefinedError } from '@orpc/client'
import { Effect, Schema, Stream } from 'effect'

import type { RiptideApi } from '@/api/client'
import { apiQueryStream, readApi, readQueryClient } from '@/effect-ui/query.ui'

import { AccessibleNowRedirect } from './AccessibleNowRedirect.ui'
import { InvitationPendingScreen } from './InvitationPendingScreen.ui'
import { RequestAccessScreen } from './RequestAccessScreen.ui'
import { RequestPendingScreen } from './RequestPendingScreen.ui'
import { ResourceNotFound } from './ResourceNotFound.ui'
import { SwitchOrganizationPrompt } from './SwitchOrganizationPrompt.ui'

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type ArtifactLookup = Awaited<ReturnType<RiptideApi['client']['public']['artifacts']['info']>>

// The query's outcome, with `isDefinedError` already asked where the error's type is known.
type LookupResult =
	| { readonly status: 'Loading' }
	| { readonly status: 'NotFound' }
	| { readonly status: 'Failed' }
	| { readonly status: 'Loaded'; readonly lookup: ArtifactLookup | undefined }

const RequestAccessFlowMessage = UiSchema.TaggedEnum({
	ChangedLookup: { lookup: opaque<LookupResult>() },
	ClickedRetry: {},
})

// `lookupQuery.refetch()`: refetch the query the subscription observes (its observer's `retry: false` stays).
const RetryLookup = Command.make(
	'cloud/request-access-flow/RetryLookup',
	{ args: { artifactId: Schema.String } },
	({ artifactId }) =>
		Effect.promise(() =>
			readQueryClient().refetchQueries({
				queryKey: readApi().queryClient.public.artifacts.info.queryOptions({ input: { artifactId } }).queryKey,
			}),
		).pipe(Effect.as(Component.noop)),
)

// What a shared-artifact link shows to a visitor: the lookup's outcome as a screen.
// Draw it as `RequestAccessFlow(h, { props: { artifactId } })`.
export const RequestAccessFlow = Html.component({
	name: 'RequestAccessFlow',
	props: Schema.Struct({ artifactId: Schema.String }),
	// Undefined until the observer reports: `useQuery` is loading on its first render.
	model: Schema.Struct({ lookup: Schema.UndefinedOr(opaque<LookupResult>()) }),
	message: RequestAccessFlowMessage,
}).make({
	init: () => ({ lookup: undefined }),
	update: {
		ChangedLookup: ($, { lookup }) => $.evolve({ lookup }),
		ClickedRetry: ($) => $.run(RetryLookup.make({ artifactId: $.props.artifactId })),
	},
	subscriptions: ({ props }) => [
		uuidRegex.test(props.artifactId) &&
			Subscription.make('lookup', props.artifactId, (artifactId) =>
				apiQueryStream(({ queryClient }) => ({
					...queryClient.public.artifacts.info.queryOptions({ input: { artifactId } }),
					retry: false,
				})).pipe(
					Stream.map((query): LookupResult => {
						if (query.isLoading) {
							return { status: 'Loading' }
						}
						if (query.isError) {
							return isDefinedError(query.error) && query.error.code === 'NOT_FOUND'
								? { status: 'NotFound' }
								: { status: 'Failed' }
						}
						return { status: 'Loaded', lookup: query.data }
					}),
					Stream.map((lookup) => RequestAccessFlowMessage.ChangedLookup({ lookup })),
				),
			),
	],
	view: (h, model) => {
		const { artifactId } = h.props
		if (!uuidRegex.test(artifactId)) {
			return ResourceNotFound(h, { key: 'not-found' })
		}

		const query = model.lookup
		if (query === undefined || query.status === 'Loading') {
			return h.div
				.class('flex items-center justify-center h-full')
				.children(SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8 text-muted-foreground' }))
		}

		if (query.status === 'NotFound') {
			return ResourceNotFound(h, { key: 'not-found' })
		}

		if (query.status === 'Failed') {
			return h.div.class('flex items-center justify-center h-full').children(
				Card(h, { class: 'p-8 text-center max-w-md' }).children(
					h.p.class('text-destructive mb-4').children('Failed to check artifact access'),
					Button(h, { variant: 'outline' })
						.on('click', () => RequestAccessFlowMessage.ClickedRetry())
						.children('Retry'),
				),
			)
		}

		const lookup = query.lookup
		if (!lookup) {
			return ResourceNotFound(h, { key: 'not-found' })
		}
		if (lookup.accessible === true) {
			if (lookup.requiresOrgSwitch === true) {
				return SwitchOrganizationPrompt(h, {
					key: 'switch-organization',
					props: {
						workosOrganizationId: lookup.workosOrganizationId,
						organizationName: lookup.organizationName,
					},
				})
			}
			return AccessibleNowRedirect(h, { key: 'accessible-now' })
		}
		switch (lookup.myRequestStatus) {
			case 'pending':
				return RequestPendingScreen(h, { key: 'pending', props: { artifactId, lookup } })
			case 'invited':
				return InvitationPendingScreen(h, { lookup })
			case 'archived':
			case 'none':
				return RequestAccessScreen(h, { key: 'request-access', props: { artifactId, lookup } })
		}
	},
})

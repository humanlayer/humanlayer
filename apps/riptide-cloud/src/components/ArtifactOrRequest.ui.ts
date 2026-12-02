import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'

import { ArtifactViewer } from './ArtifactViewer.ui'
import { RequestAccessFlow } from './RequestAccessFlow.ui'

const artifactLookupStream = (artifactId: string) =>
	syncLiveQueryStream((q, { artifactsCollection }) =>
		q.from({ artifacts: artifactsCollection }).where(({ artifacts }) => eq(artifacts.id, artifactId)),
	)

type ArtifactRead = Stream.Success<ReturnType<typeof artifactLookupStream>>

const ArtifactLoading = <Msg>(h: Html.H<Msg>) =>
	h.div
		.class('flex items-center justify-center h-full')
		.children(SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8 text-muted-foreground' }))

const ReloadPage = Command.make('cloud/artifact-or-request/ReloadPage', {}, () =>
	Effect.sync(() => window.location.reload()).pipe(Effect.as(Component.noop)),
)

const AuthedMessage = UiSchema.TaggedEnum({
	ChangedRead: { read: opaque<ArtifactRead>() },
	ClickedRetry: {},
})

const AuthedArtifactOrRequest = Html.component({
	name: 'AuthedArtifactOrRequest',
	props: Schema.Struct({ artifactId: Schema.String }),
	model: Schema.Struct({ read: opaque<ArtifactRead>() }),
	message: AuthedMessage,
}).make({
	init: () => ({ read: noLiveQueryRead() }),
	update: {
		ChangedRead: ($, { read }) => $.evolve({ read }),
		ClickedRetry: ($) => $.run(ReloadPage.make({})),
	},
	subscriptions: ({ props }) => [
		Subscription.make('artifact', props.artifactId, (artifactId) =>
			artifactLookupStream(artifactId).pipe(Stream.map((read) => AuthedMessage.ChangedRead({ read }))),
		),
	],
	view: (h, model) => {
		const { artifactId } = h.props
		const artifact = model.read.data?.[0]

		if (artifact) {
			return ArtifactViewer(h, { key: 'viewer', props: { artifactId, artifact } })
		}

		if (model.read.isError) {
			return h.div.class('flex items-center justify-center h-full').children(
				Card(h, { class: 'p-8 text-center max-w-md' }).children(
					h.p.class('text-destructive mb-4').children('Failed to load artifact'),
					Button(h, { variant: 'outline' })
						.on('click', () => AuthedMessage.ClickedRetry())
						.children('Retry'),
				),
			)
		}

		if (model.read.isLoading) {
			return ArtifactLoading(h)
		}

		return RequestAccessFlow(h, { key: 'request-access', props: { artifactId } })
	},
})

const ArtifactOrRequestMessage = UiSchema.TaggedEnum({
	ChangedAuth: { isLoading: Schema.Boolean, signedIn: Schema.Boolean },
})

// What a shared-artifact link shows: the artifact, or the request-access flow when it is not visible.
// Draw it as `ArtifactOrRequest(h, { props: { artifactId } })`.
export const ArtifactOrRequest = Html.component({
	name: 'ArtifactOrRequest',
	props: Schema.Struct({ artifactId: Schema.String }),
	model: Schema.Struct({ isLoading: Schema.Boolean, signedIn: Schema.Boolean }),
	message: ArtifactOrRequestMessage,
}).make({
	// `useAuth()` before the provider reports: loading, no user.
	init: () => ({ isLoading: true, signedIn: false }),
	update: {
		ChangedAuth: ($, { isLoading, signedIn }) => $.evolve({ isLoading, signedIn }),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ isLoading, user }) => `${isLoading}:${!!user}`),
				Stream.changes,
				Stream.map((key) =>
					ArtifactOrRequestMessage.ChangedAuth({
						isLoading: key.startsWith('true'),
						signedIn: key.endsWith(':true'),
					}),
				),
			),
		),
	],
	view: (h, model) => {
		// Canonical artifact URLs require authentication. AuthEnforcer redirects the signed-out state.
		if (model.isLoading || !model.signedIn) {
			return ArtifactLoading(h)
		}
		return AuthedArtifactOrRequest(h, { key: 'authed', props: { artifactId: h.props.artifactId } })
	},
})

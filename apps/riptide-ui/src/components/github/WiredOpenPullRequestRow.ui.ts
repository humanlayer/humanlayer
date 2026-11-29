import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactDeliveryCapability } from '@humanlayer/ui/artifact-viewer-v2'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { getSessionDeliveryCapability } from '@/components/comment-delivery/useSessionDeliveryCapability'
import { sessionDeliveryCapabilityStream } from '@/components/comment-delivery/useSessionDeliveryCapability.ui'

import { OpenPullRequestRow } from './OpenPullRequestRow.ui'
import {
	beginOpenPullRequestDelivery,
	idleOpenPullRequestDelivery,
	type OpenPullRequestDeliveryProgress,
	openPullRequest,
} from './useOpenPullRequestDelivery.ui'

export const WiredOpenPullRequestRowProps = Schema.Struct({
	/** The session a send goes to; null on a task page, where the prompt is copied instead. */
	sessionId: Schema.NullOr(Schema.String),
})

const WiredOpenPullRequestRowMessage = UiSchema.TaggedEnum({
	ChangedCapability: { capability: opaque<ArtifactDeliveryCapability>() },
	RequestedOpenPullRequest: { instructions: Schema.NullOr(Schema.String) },
	CompletedOpenPullRequest: { progress: opaque<OpenPullRequestDeliveryProgress>() },
})

// The delivery's mutation function; its result is the settled progress.
const OpenPullRequest = Command.make(
	'app/github/OpenPullRequest',
	{ args: { capability: opaque<ArtifactDeliveryCapability>(), instructions: Schema.NullOr(Schema.String) } },
	({ capability, instructions }) =>
		openPullRequest({ capability, instructions }).pipe(
			Effect.map((progress) => WiredOpenPullRequestRowMessage.CompletedOpenPullRequest({ progress })),
		),
)

/**
 * The "Open a draft PR" row behind a branch with none, wired to the session's delivery.
 * Draw it as `WiredOpenPullRequestRow(h, { props: { sessionId } })`.
 */
export const WiredOpenPullRequestRow = Html.component({
	name: 'WiredOpenPullRequestRow',
	props: WiredOpenPullRequestRowProps,
	model: Schema.Struct({
		capability: opaque<ArtifactDeliveryCapability>(),
		progress: opaque<OpenPullRequestDeliveryProgress>(),
	}),
	message: WiredOpenPullRequestRowMessage,
	restore: false,
}).make({
	init: () => ({ capability: getSessionDeliveryCapability(null), progress: idleOpenPullRequestDelivery }),
	update: {
		ChangedCapability: ($, { capability }) => $.evolve({ capability }),
		RequestedOpenPullRequest: ($, { instructions }) => {
			const begun = beginOpenPullRequestDelivery($.model.progress)
			if (begun === null) {
				return $.model
			}
			return $.evolve({ progress: begun }).run(
				OpenPullRequest.make({ capability: $.model.capability, instructions }),
			)
		},
		CompletedOpenPullRequest: ($, { progress }) => $.evolve({ progress }),
	},
	subscriptions: ({ props }) => [
		Subscription.make('delivery-capability', [props.sessionId], ([sessionId]) =>
			sessionDeliveryCapabilityStream(sessionId ?? undefined).pipe(
				Stream.map((capability) => WiredOpenPullRequestRowMessage.ChangedCapability({ capability })),
			),
		),
	],
	view: (h, model) =>
		OpenPullRequestRow(h, {
			props: {
				kind: model.capability.kind,
				pending: model.progress.pending,
				sent: model.progress.sent,
				error: model.progress.error,
			},
			onEmit: {
				RequestedOpenPullRequest: ({ instructions }) =>
					WiredOpenPullRequestRowMessage.RequestedOpenPullRequest({ instructions }),
			},
		}),
})

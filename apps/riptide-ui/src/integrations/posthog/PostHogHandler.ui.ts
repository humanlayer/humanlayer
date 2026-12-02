import { Subscription, UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import {
	identifyPostHogUser,
	initPostHog,
	isPostHogEnabled,
	onProjectsV2Flag,
	resetPostHogIdentity,
} from '@/integrations/posthog/posthog'
import {
	enableProjectsV2ForScope,
	subscribeToProjectsV2Assignment,
} from '@/integrations/posthog/projects-v2-assignment'
import { subscribeToWorkflowSelectorAssignment } from '@/integrations/posthog/workflow-selector-assignment.ui'

const ProjectsV2AssignmentSync = Html.component({
	name: 'ProjectsV2AssignmentSync',
	props: Schema.Struct({ userId: Schema.String, scope: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	subscriptions: ({ props }) => [
		Subscription.make('projects-v2-assignment', [props.userId, props.scope], ([userId, scope]) =>
			heldStream({
				hold: () => {
					// The hook read the client once, when it mounted.
					const { client } = readApi()
					return subscribeToProjectsV2Assignment({
						subscribe: (callback) => onProjectsV2Flag(userId, callback),
						save: (variant) => client.auth.user.settings.update({ projectsV2AssignedVariant: variant }),
						enable: () => enableProjectsV2ForScope(scope),
					})
				},
			}),
		),
	],
	view: () => View.text(''),
})

const PostHogIdentifiedSessionMessage = UiSchema.TaggedEnum({
	IdentifiedUser: {},
	ChangedOrganizationId: { organizationId: Schema.NullOr(Schema.String) },
})

const organizationIdOf = (auth: { readonly organizationId?: string | null | undefined }) => auth.organizationId ?? null

// The WorkOS identity is installed before the Projects V2 subscription starts, so it never reads flags for an anonymous person.
const PostHogIdentifiedSession = Html.component({
	name: 'PostHogIdentifiedSession',
	props: Schema.Struct({ userId: Schema.String }),
	model: Schema.Struct({ identified: Schema.Boolean, organizationId: Schema.NullOr(Schema.String) }),
	message: PostHogIdentifiedSessionMessage,
}).make({
	init: () => ({ identified: false, organizationId: organizationIdOf(readBridge(AuthBridge)) }),
	update: {
		IdentifiedUser: ($) => $.evolve({ identified: true }),
		ChangedOrganizationId: ($, { organizationId }) => $.evolve({ organizationId }),
	},
	subscriptions: ({ props }) => [
		// The two mount effects of the React component: init, identify and follow the workflow selector; reset the identity on unmount.
		Subscription.make('identify', [props.userId], ([userId]) =>
			Stream.callback<typeof PostHogIdentifiedSessionMessage.Type>((queue) =>
				Effect.acquireRelease(
					Effect.sync(() => {
						initPostHog()
						identifyPostHogUser(userId)
						Queue.offerUnsafe(queue, PostHogIdentifiedSessionMessage.IdentifiedUser())
						return subscribeToWorkflowSelectorAssignment(userId)
					}),
					(stopWorkflowSelector) =>
						Effect.sync(() => {
							stopWorkflowSelector()
							resetPostHogIdentity()
						}),
				),
			),
		),
		Subscription.make(
			'organization',
			bridgeStream(AuthBridge).pipe(
				Stream.map(organizationIdOf),
				Stream.changes,
				Stream.map((organizationId) =>
					PostHogIdentifiedSessionMessage.ChangedOrganizationId({ organizationId }),
				),
			),
		),
	],
	view: (h, model) => {
		if (!model.identified || !model.organizationId) {
			return View.text('')
		}
		// Keyed like SettingsSyncHandler: the group is saved per organization, and switching organizations does not remount this identified session.
		const scope = `${h.props.userId}:${model.organizationId}`
		return ProjectsV2AssignmentSync(h, { key: scope, props: { userId: h.props.userId, scope } })
	},
})

const PostHogHandlerMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
})

const userIdOf = (auth: { readonly user: { readonly id: string } | null }) => auth.user?.id ?? null

/**
 * Initializes PostHog once and identifies the authenticated WorkOS user.
 * Draws nothing: `PostHogHandler(h, { props: {} })`.
 */
export const PostHogHandler = Html.component({
	name: 'PostHogHandler',
	props: Schema.Struct({}),
	model: Schema.Struct({ userId: Schema.NullOr(Schema.String) }),
	message: PostHogHandlerMessage,
}).make({
	init: () => ({ userId: userIdOf(readBridge(AuthBridge)) }),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
	},
	subscriptions: () => [
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map(userIdOf),
				Stream.changes,
				Stream.map((userId) => PostHogHandlerMessage.ChangedUserId({ userId })),
			),
		),
	],
	view: (h, model) => {
		if (!isPostHogEnabled() || model.userId === null) {
			return View.text('')
		}
		// Keyed by user ID so a different signed-in user re-identifies.
		return PostHogIdentifiedSession(h, { key: model.userId, props: { userId: model.userId } })
	},
})

import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Schema, Stream } from 'effect'

import { ContinueSessionInput } from '@/components/ContinueSessionInput.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import {
	authUserStream,
	multiplayerPromptingEnabledStream,
	sharedResponseOptionsOf,
} from '@/hooks/session-detail/use-response-editor-collaboration.ui'
import { type SessionUiStore, SessionUiStoreSchema } from '@/hooks/stores/sessionUiStore.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { multiplayerPromptingNowStream } from '@/hooks/useMultiplayerPromptingNow.ui'
import { sessionQueuedMessagesStream } from '@/hooks/useSessionQueuedMessages.ui'
import { userInfoStream } from '@/hooks/useUserInfo.ui'

import type { SessionDetailContextValue } from './SessionDetailProvider.ui'
import { SessionQueuedMessages } from './SessionQueuedMessages.ui'

type AuthUser = Stream.Success<ReturnType<typeof authUserStream>>

const SessionPromptEditorAreaMessage = UiSchema.TaggedEnum({
	ChangedAuthUser: { auth: opaque<AuthUser>() },
	ChangedDbOrganizationId: { dbOrganizationId: Schema.NullOr(Schema.String) },
	ChangedOrganizationFeatureEnabled: { enabled: Schema.Boolean },
	Ticked: { now: Schema.Number },
	ChangedQueuedCount: { count: Schema.Number },
})

const authNow = (): AuthUser => {
	if (!hasBridge(AuthBridge)) {
		return { userId: undefined, getAccessToken: () => Promise.reject(new Error('Not signed in')) }
	}
	const { user, getAccessToken } = readBridge(AuthBridge)
	return { userId: user?.id, getAccessToken }
}

type EditorAreaMessage = typeof SessionPromptEditorAreaMessage.Type

// The editor and its wrapper. The options are rebuilt only when what identifies them changes: `useSharedResponseOptions` made a new object each render.
const EditorArea = (
	h: Html.H<EditorAreaMessage>,
	detail: SessionDetailContextValue,
	sessionUiStore: SessionUiStore,
	className: string | undefined,
	organizationId: string | null,
	memberId: string | null,
	contentAccess: 'read-write' | 'read-only',
	getAccessToken: () => Promise<string>,
) => {
	const collaborationOptions =
		organizationId !== null && memberId !== null
			? {
					organizationId,
					sessionId: detail.sessionId,
					memberId,
					contentAccess,
					getAccessToken,
					syncOrigin: import.meta.env.VITE_PUBLIC_SYNC_ORIGIN,
				}
			: undefined
	return ContinueSessionInput(h, { props: { detail, sessionUiStore, className, collaborationOptions } })
}

const SessionPromptEditorAreaProps = Schema.Struct({
	detail: opaque<SessionDetailContextValue>(),
	sessionUiStore: SessionUiStoreSchema,
	isConversationAbove: Schema.optional(Schema.Boolean),
})

/**
 * The editor half of the prompt area: the `shrink-0` box around the continue-session editor, or nothing when the viewer
 * cannot see the session and has no shared-editor access. It reads the queue length (the editor docks under a non-empty
 * queue) and the shared-editor options that React read in `SessionPromptArea`.
 */
export const SessionPromptEditorArea = Html.component({
	name: 'SessionPromptEditorArea',
	props: SessionPromptEditorAreaProps,
	model: Schema.Struct({
		auth: opaque<AuthUser>(),
		dbOrganizationId: Schema.NullOr(Schema.String),
		organizationFeatureEnabled: Schema.Boolean,
		// The hook's `initialData`.
		now: Schema.Number,
		queuedCount: Schema.Number,
	}),
	message: SessionPromptEditorAreaMessage,
	restore: false,
}).make({
	init: () => ({
		auth: authNow(),
		dbOrganizationId: null,
		organizationFeatureEnabled: useSettingsStore.getState().orgSettings.multiplayerPromptingEnabled,
		now: Date.now(),
		queuedCount: 0,
	}),
	update: {
		ChangedAuthUser: ($, { auth }) => $.evolve({ auth }),
		ChangedDbOrganizationId: ($, { dbOrganizationId }) => $.evolve({ dbOrganizationId }),
		ChangedOrganizationFeatureEnabled: ($, { enabled }) => $.evolve({ organizationFeatureEnabled: enabled }),
		Ticked: ($, { now }) => $.evolve({ now }),
		ChangedQueuedCount: ($, { count }) => $.evolve({ queuedCount: count }),
	},
	subscriptions: ({ props }) => {
		const { detail } = props
		const canViewSession = detail.accessLevel !== 'no_access'
		const expiresAt = detail.session.multiplayer_prompting_expires_at
		return [
			Subscription.make(
				'auth-user',
				authUserStream().pipe(Stream.map((auth) => SessionPromptEditorAreaMessage.ChangedAuthUser({ auth }))),
			),
			Subscription.make(
				'db-organization-id',
				userInfoStream().pipe(
					Stream.map((user) => user.dbOrganizationId ?? null),
					Stream.changes,
					Stream.map((dbOrganizationId) =>
						SessionPromptEditorAreaMessage.ChangedDbOrganizationId({ dbOrganizationId }),
					),
				),
			),
			Subscription.make(
				'organization-feature-enabled',
				multiplayerPromptingEnabledStream().pipe(
					Stream.map((enabled) =>
						SessionPromptEditorAreaMessage.ChangedOrganizationFeatureEnabled({ enabled }),
					),
				),
			),
			Subscription.make('prompting-now', [expiresAt?.toString() ?? null], ([key]) =>
				multiplayerPromptingNowStream(key === null ? null : BigInt(key)).pipe(
					Stream.map((now) => SessionPromptEditorAreaMessage.Ticked({ now })),
				),
			),
			Subscription.make('queued-count', [canViewSession ? detail.sessionId : null], ([sessionId]) =>
				sessionQueuedMessagesStream(sessionId ?? undefined).pipe(
					Stream.map(({ count }) => SessionPromptEditorAreaMessage.ChangedQueuedCount({ count })),
					Stream.changes,
				),
			),
		]
	},
	view: (h, model) => {
		const { detail, sessionUiStore, isConversationAbove = true } = h.props
		const canViewSession = detail.accessLevel !== 'no_access'
		const options = sharedResponseOptionsOf({
			session: detail.session,
			canPrompt: detail.canSendPrompt,
			userId: model.auth.userId,
			getAccessToken: model.auth.getAccessToken,
			dbOrganizationId: model.dbOrganizationId ?? undefined,
			organizationFeatureEnabled: model.organizationFeatureEnabled,
			now: model.now,
		})
		// Session access levels describe prompt/task capability, not the shared document's organization-reader policy.
		if (!canViewSession && options === undefined) {
			return h.text('')
		}
		// A non-empty queue docks flush on top of the editor as one composer unit: no gap between them, and the editor drops its top rounding.
		const hasQueuedMessages = model.queuedCount > 0
		const isBelowStatusBar = isConversationAbove && detail.isRunning
		return h.div
			.class(cn('shrink-0', !hasQueuedMessages && !isBelowStatusBar && 'pt-4'))
			.children(
				h.lazy(
					EditorArea,
					detail,
					sessionUiStore,
					hasQueuedMessages ? 'rounded-t-none' : undefined,
					options?.organizationId ?? null,
					options?.memberId ?? null,
					options?.contentAccess ?? 'read-only',
					model.auth.getAccessToken,
				),
			)
	},
})

/**
 * The input area below the conversation stream: the queued-messages pane and the continue-session editor. React drew a
 * fragment, so this returns the two siblings for the caller to spread into `.children(...)`:
 * `parent.children(SessionPromptArea(h, { detail, sessionUiStore, isConversationAbove?, onSendNow: (id) => msg }))`.
 * `detail` is `useSessionDetail()` and `sessionUiStore` is `useSessionUiStoreApi()`. `onSendNow(id)` is
 * `detail.sendControls.handleSendNow(id)`, which the caller runs. A caller that draws it twice in one view gives each a `key`.
 */
export const SessionPromptArea = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly detail: SessionDetailContextValue
		readonly sessionUiStore: SessionUiStore
		readonly isConversationAbove?: boolean | undefined
		readonly onSendNow: (id: string) => NoInfer<Msg>
	},
) => {
	const { detail, sessionUiStore } = input
	const canViewSession = detail.accessLevel !== 'no_access'
	const key = input.key ?? 'prompt-area'
	return [
		canViewSession
			? SessionQueuedMessages(h, {
					key,
					props: {
						sessionId: detail.sessionId,
						canManageSession: detail.canManageSession,
						canSendPrompt: detail.canSendPrompt,
						showSenderNames: detail.conversation.showSenderNames,
						updateQueuedMessage: detail.sessionActions.updateQueuedMessage,
						deleteQueuedMessage: detail.sessionActions.deleteQueuedMessage,
					},
					onEmit: { RequestedSendNow: ({ id }) => input.onSendNow(id) },
				})
			: null,
		SessionPromptEditorArea(h, {
			key,
			props: { detail, sessionUiStore, isConversationAbove: input.isConversationAbove },
		}),
	]
}

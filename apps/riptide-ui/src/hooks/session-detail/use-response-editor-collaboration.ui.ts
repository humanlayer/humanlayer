import {
	RESPONSE_EDITOR_DOCUMENT_ID,
	responseEditorCollaborationBasePath,
	type ResponseEditorKey,
} from '@humanlayer/streams/response-editor-collaboration'
import type { RichTextEditorBinding } from '@humanlayer/ui/components/rich-text-editor.ui'
import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { YjsProvider } from '@humanlayer/y-durable-streams'
import type { Content, Editor } from '@tiptap/core'
import { yDocToProsemirrorJSON } from '@tiptap/y-tiptap'
import { Effect, Queue, Stream } from 'effect'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { readRetainedResponse, retainSharedResponse } from '@/hooks/stores/shared-response-retention-store'
import { isMultiplayerPromptingActive } from '@/hooks/useMultiplayerPromptingNow.ui'
import { captureException } from '@/integrations/sentry/sentry'

import { createResponsePresence } from './response-editor-presence'
import type { SessionDetailSession } from './useSessionDetailData.ui'

export function isSharedResponseEligible(input: {
	existingDesktopSession: boolean
	sharingActive: boolean
	organizationFeatureEnabled: boolean
	sameOrganization: boolean
}): boolean {
	return (
		input.existingDesktopSession &&
		input.sharingActive &&
		input.organizationFeatureEnabled &&
		input.sameOrganization
	)
}

export type SharedResponseStatus = 'connecting' | 'connected' | 'reconnecting' | 'view-only' | 'access-lost'
export interface SharedResponseOptions extends ResponseEditorKey {
	memberId: string
	contentAccess: 'read-write' | 'read-only'
	getAccessToken: () => Promise<string>
	syncOrigin: string
}
export interface SharedResponseSnapshot {
	status: SharedResponseStatus
	content: Content
}

/** Called only by a mounted, keyed owner. No network/timer resources during render. */
export function createSharedResponseOwner(options: SharedResponseOptions) {
	const document = new Y.Doc()
	const awareness = new Awareness(document)
	const provider = new YjsProvider({
		doc: document,
		awareness,
		baseUrl: `${options.syncOrigin}${responseEditorCollaborationBasePath(options)}`,
		docId: RESPONSE_EDITOR_DOCUMENT_ID,
		headers: { Authorization: async () => `Bearer ${await options.getAccessToken()}` },
		contentAccess: options.contentAccess,
		retainedState: readRetainedResponse(options),
		connect: false,
	})
	awareness.setLocalState({ user: { memberId: options.memberId }, session: { present: true }, cursor: null })
	const presence = createResponsePresence(awareness)
	provider.on('awarenessReady', () => presence.setConnected(true))
	const binding: Extract<RichTextEditorBinding, { mode: 'collaborative' }> = {
		mode: 'collaborative',
		document,
		awareness,
		fragment: 'response',
		localUser: { memberId: options.memberId },
	}
	let snapshot: SharedResponseSnapshot = {
		status: 'connecting',
		content: yDocToProsemirrorJSON(document, 'response'),
	}
	let everConnected = false
	let contentAccess = options.contentAccess
	let accessLost = false
	let destroyed = false
	const listeners = new Set<() => void>()
	const notify = () => {
		for (const listener of listeners) listener()
	}
	const update = () => {
		if (accessLost) return
		retainSharedResponse(options, document)
		snapshot = { ...snapshot, content: yDocToProsemirrorJSON(document, 'response') }
		notify()
	}
	provider.on('status', (status) => {
		if (destroyed || accessLost) return
		if (status !== 'connected') presence.setConnected(false)
		if (status === 'connected') everConnected = true
		snapshot = {
			...snapshot,
			status:
				status === 'connected'
					? contentAccess === 'read-only'
						? 'view-only'
						: 'connected'
					: everConnected
						? 'reconnecting'
						: 'connecting',
		}
		notify()
	})
	provider.on('access', (access) => {
		if (destroyed) return
		contentAccess = 'read-only'
		accessLost = access === 'access-lost'
		awareness.setLocalStateField('cursor', null)
		if (accessLost) presence.setConnected(false)
		snapshot = {
			...snapshot,
			status: accessLost ? 'access-lost' : 'view-only',
			content: accessLost ? null : snapshot.content,
		}
		notify()
	})
	provider.on('error', (error) => {
		captureException(error)
		if (destroyed || accessLost) return
		everConnected = true
		snapshot = { ...snapshot, status: 'reconnecting' }
		notify()
	})
	document.on('update', update)
	void provider.connect()
	return {
		binding,
		presence,
		provider,
		retry: async () => {
			await provider.disconnect()
			if (!destroyed) await provider.connect()
		},
		getSnapshot: () => snapshot,
		subscribe: (listener: () => void) => {
			listeners.add(listener)
			return () => {
				listeners.delete(listener)
			}
		},
		destroy: () => {
			if (destroyed) return
			destroyed = true
			retainSharedResponse(options, document)
			document.off('update', update)
			presence.destroy()
			provider.destroy()
			awareness.destroy()
			document.destroy()
			listeners.clear()
		},
	}
}

export type SharedResponseOwner = ReturnType<typeof createSharedResponseOwner>

// `useSharedResponseOptions(session, canPrompt)` as a pure function. The owner keeps in its Model: `user` / `getAccessToken`
// from `bridgeStream(AuthBridge)` (`opaque`), `dbOrganizationId` from `userInfoStream()` (useUserInfo.ui), `now` from
// `multiplayerPromptingNowStream(session.multiplayer_prompting_expires_at)` (useMultiplayerPromptingNow.ui) and
// `organizationFeatureEnabled` from `multiplayerPromptingEnabledStream()` below.
export const sharedResponseOptionsOf = (input: {
	readonly session: Pick<
		SessionDetailSession,
		| 'id'
		| 'organization_id'
		| 'multiplayer_prompting_user_ids'
		| 'multiplayer_prompting_started_at'
		| 'multiplayer_prompting_expires_at'
	>
	readonly canPrompt: boolean
	readonly userId: string | undefined
	readonly getAccessToken: () => Promise<string>
	readonly dbOrganizationId: string | undefined
	readonly organizationFeatureEnabled: boolean
	readonly now: number
}): SharedResponseOptions | undefined => {
	const { session, dbOrganizationId } = input
	const eligible = isSharedResponseEligible({
		existingDesktopSession: true,
		sharingActive: isMultiplayerPromptingActive(
			session.multiplayer_prompting_user_ids ?? [],
			session.multiplayer_prompting_started_at,
			session.multiplayer_prompting_expires_at,
			input.now,
		),
		organizationFeatureEnabled: input.organizationFeatureEnabled,
		sameOrganization: !!dbOrganizationId && dbOrganizationId === session.organization_id,
	})
	if (!eligible || !input.userId || !dbOrganizationId) {
		return undefined
	}
	return {
		organizationId: dbOrganizationId,
		sessionId: session.id,
		memberId: input.userId,
		getAccessToken: input.getAccessToken,
		contentAccess: input.canPrompt ? 'read-write' : 'read-only',
		syncOrigin: import.meta.env.VITE_PUBLIC_SYNC_ORIGIN,
	}
}

// `useSettingsStore((state) => state.orgSettings.multiplayerPromptingEnabled)`.
export const multiplayerPromptingEnabledStream = (): Stream.Stream<boolean> =>
	zustandStream(useSettingsStore, (state) => state.orgSettings.multiplayerPromptingEnabled)

// The signed-in user's id and token getter, the pair `useAuth()` gave `useSharedResponseOptions`.
export const authUserStream = (): Stream.Stream<{
	readonly userId: string | undefined
	readonly getAccessToken: () => Promise<string>
}> =>
	bridgeStream(AuthBridge).pipe(
		Stream.map((auth) => ({ userId: auth.user?.id, getAccessToken: auth.getAccessToken })),
		Stream.changesWith(
			(left, right) => left.userId === right.userId && left.getAccessToken === right.getAccessToken,
		),
	)

export interface SharedResponseKey {
	readonly organizationId: string
	readonly sessionId: string
	readonly memberId: string
	readonly contentAccess: 'read-write' | 'read-only'
}

// Subscription deps are primitives: key on `[organizationId, sessionId, memberId, contentAccess]` (what the parent keyed
// the subtree by) and rebuild the options here. The token getter always reads the latest bridged auth.
export const sharedResponseOptionsFromKey = (key: SharedResponseKey): SharedResponseOptions => ({
	...key,
	getAccessToken: () => readBridge(AuthBridge).getAccessToken(),
	syncOrigin: import.meta.env.VITE_PUBLIC_SYNC_ORIGIN,
})

export interface ResponseEditorCollaboration extends SharedResponseSnapshot {
	readonly owner: SharedResponseOwner
}

// The Model field starts `null` (the hook returned `null` until its mount effect ran) and holds `opaque<ResponseEditorCollaboration | null>()`.
// `useResponseEditorCollaboration(options, editorRef)` as a Stream of its value: it creates the owner when the
// Subscription starts and destroys it when the Subscription stops, emitting the owner with its snapshot on every change.
//   Subscription.make('response-collaboration', [org, session, member, access], ([organizationId, sessionId, memberId, contentAccess]) =>
//     responseEditorCollaborationStream(sharedResponseOptionsFromKey({ ... }), () => editorRef()).pipe(Stream.map(Changed)))
// A keyed replacement may already have assigned the shared editor before this one stops, so `getEditor` must return
// the editor currently shown: it is destroyed only while it still holds this owner's document. On stop the Model
// field must be reset by the update that stops declaring the Subscription.
export const responseEditorCollaborationStream = (
	options: SharedResponseOptions,
	getEditor: () => Editor | null | undefined,
): Stream.Stream<ResponseEditorCollaboration> =>
	Stream.callback<ResponseEditorCollaboration>(
		(queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const owner = createSharedResponseOwner(options)
					const emit = () => {
						Queue.offerUnsafe(queue, { owner, ...owner.getSnapshot() })
					}
					const unsubscribe = owner.subscribe(emit)
					emit()
					return { owner, unsubscribe }
				}),
				({ owner, unsubscribe }) =>
					Effect.sync(() => {
						unsubscribe()
						const editor = getEditor()
						const binding = editor?.extensionManager.extensions.find(
							(extension) => extension.name === 'collaboration',
						)
						if (binding?.options.document === owner.binding.document) {
							editor?.destroy()
						}
						owner.destroy()
					}),
			),
		{ bufferSize: 1, strategy: 'sliding' },
	)

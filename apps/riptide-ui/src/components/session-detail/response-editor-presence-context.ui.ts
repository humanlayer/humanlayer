import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import type { createResponsePresence, ResponsePresenceSnapshot } from '@/hooks/session-detail/response-editor-presence'
import {
	projectCollaborationParticipants,
	resolveCollaborationIdentities,
} from '@/hooks/session-detail/response-editor-presence'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'

export type ResponsePresenceStore = ReturnType<typeof createResponsePresence>

// The port of `useMultiplayerPresence`'s subscription. React read the store from `ResponseEditorPresenceContext`; a port gets it as a prop from the component that owns the editor (`null` when there is none).
// Use it as `Subscription.make('presence', multiplayerPresenceStream(store).pipe(Stream.map(toMessage)))`: the stream restarts when the store identity changes, so key it on something primitive the store is tied to.
export const multiplayerPresenceStream = (
	store: ResponsePresenceStore | null,
): Stream.Stream<ResponsePresenceSnapshot | null> =>
	storeStream({
		subscribe: store?.subscribe ?? (() => () => {}),
		read: store?.getSnapshot ?? (() => null),
	})

// The hook's return value, from a snapshot `multiplayerPresenceStream` emitted.
export const projectMultiplayerPresence = (
	presence: ResponsePresenceSnapshot | null,
	ownerId: string,
	invitedIds: readonly string[],
	members: ReadonlyMap<string, OrgMember>,
) => ({
	liveParticipants: presence
		? projectCollaborationParticipants(ownerId, invitedIds, presence, resolveCollaborationIdentities(members))
		: undefined,
	checkingPresence: presence?.checking,
})

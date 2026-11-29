import { readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Data, Effect } from 'effect'

import {
	createMultiplayerPromptingActions,
	type UpdateMultiplayerPromptingParams,
} from '@/actions/multiplayer-prompting'
import { SyncInternalBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'

// `useMultiplayerPromptingActions()` for a Command body: the same `createMultiplayerPromptingActions` over the bridged
// API client and the sessions `confirmTx`. Call it where the actions are used, not once: it reads what the bridge holds now.
export const readMultiplayerPromptingActions = () => {
	const internal = readBridge(SyncInternalBridge)
	if (internal === null) {
		throw new Error('useMultiplayerPromptingActions must be used within a SyncProvider')
	}
	return createMultiplayerPromptingActions(readApi().client, internal.confirmTx.sessions)
}

export class MultiplayerPromptingUpdateRejected extends Data.TaggedError('MultiplayerPromptingUpdateRejected')<{
	readonly message: string
}> {}

// `actions.update(params)` as an Effect that fails with the rejection's message.
export const updateMultiplayerPrompting = (params: UpdateMultiplayerPromptingParams) =>
	Effect.tryPromise({
		try: () => readMultiplayerPromptingActions().update(params),
		catch: (error) =>
			new MultiplayerPromptingUpdateRejected({ message: error instanceof Error ? error.message : String(error) }),
	})

import { Effect } from 'effect'

import { DaemonApi } from '../daemon-api/daemon-api.service'
import { DaemonCollections } from '../daemon-collections/daemon-collections.service'
import { startProviderRun } from '../start-provider-run'
import { StreamProducerLiveForSession } from '../stream-producer/stream-producer.service'
import type { PreparedClaudeRun } from './prepare-claude-session'
import type { ClaudeSdkSession } from './sdk/claude-sdk-session.service'
import { observeLiveSessionControls } from './workflows/live-controls'
import { processClaudeEvents } from './workflows/process-events'

export const processOpenClaudeSdkSession = Effect.fn('claude.process_open_sdk_session')(function* (input: {
	readonly prepared: PreparedClaudeRun
	readonly sdkSession: ClaudeSdkSession
	readonly owner?: { readonly id: string | undefined }
	readonly onResult?: Effect.Effect<void>
}) {
	const collections = yield* DaemonCollections
	const sessionId = input.prepared.session.id

	yield* observeLiveSessionControls({
		sessionId,
		collections,
		sdkSession: input.sdkSession,
		interruptState: input.prepared.interruptState,
	}).pipe(Effect.forkScoped({ startImmediately: true }))

	if (input.prepared.runAttempt) {
		const api = yield* DaemonApi
		if (!(yield* startProviderRun(api, sessionId, input.prepared.runAttempt))) return
		if (yield* input.prepared.interruptState.wasInterrupted) return
		yield* input.sdkSession.input.sendMessage(input.prepared.sdk.prompt)
	}

	yield* processClaudeEvents({
		session: input.prepared.session,
		sdkSession: input.sdkSession,
		interruptState: input.prepared.interruptState,
		onResult: input.onResult,
		owner: input.owner,
	}).pipe(Effect.provide(StreamProducerLiveForSession({ sessionId })))
})

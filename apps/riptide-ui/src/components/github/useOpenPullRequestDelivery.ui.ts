import type { ArtifactDeliveryCapability } from '@humanlayer/ui/artifact-viewer-v2'
import { formatOpenPullRequestPrompt } from '@humanlayer/ui/lib/github/open-pull-request-prompt'
import { Effect } from 'effect'

import {
	confirmSessionDelivery,
	copySessionDelivery,
	dispatchSessionDelivery,
} from '@/components/comment-delivery/useSessionDelivery.ui'

export const MESSAGES = {
	sent: 'The agent has been asked to open a draft pull request.',
	queued: 'Agent is currently working. The request to open a draft pull request has been queued.',
	copied: 'Prompt copied. Paste it into a session to open the pull request.',
} as const

// `useOpenPullRequestDelivery(sessionId)` as a progress value and one Effect for a Command body.
//   kind:    `sessionDeliveryCapabilityStream(sessionId ?? undefined)` from `useSessionDeliveryCapability.ui` gives the
//            capability; the hook's `kind` is `capability.kind`.
//   open:    `const next = beginOpenPullRequestDelivery(progress)`: null when one is pending (do nothing), else put it in
//            the Model and run `openPullRequest({ capability, instructions })`, whose result is the settled progress.
// The progress is the mutation's state: `sent` holds the receipt until the control stops rendering.

export interface OpenPullRequestDeliveryProgress {
	readonly pending: boolean
	/** Holds the receipt until a pull request appears on the branch and the control stops rendering. */
	readonly sent: boolean
	readonly error: string | null
}

export const idleOpenPullRequestDelivery: OpenPullRequestDeliveryProgress = {
	pending: false,
	sent: false,
	error: null,
}

export const beginOpenPullRequestDelivery = (
	progress: OpenPullRequestDeliveryProgress,
): OpenPullRequestDeliveryProgress | null => (progress.pending ? null : { pending: true, sent: false, error: null })

const settled = (sent: boolean, error: string | null): OpenPullRequestDeliveryProgress => ({
	pending: false,
	sent,
	error,
})

// What the rejection said, as the mutation's `error.message` did.
const messageOf = (cause: unknown): string | null => (cause instanceof Error ? cause.message : null)

// The mutation function. Past acceptance the agent has the prompt, so a sync confirmation that fails afterwards
// must not contradict the toast that already reported it: it runs on its own and its failure is dropped.
export const openPullRequest = (input: {
	readonly capability: ArtifactDeliveryCapability
	readonly instructions: string | null
}): Effect.Effect<OpenPullRequestDeliveryProgress> => {
	const { capability, instructions } = input
	const text = formatOpenPullRequestPrompt(instructions)
	if (capability.kind === 'copy') {
		return copySessionDelivery(text, MESSAGES).pipe(
			Effect.map((copied) => (copied ? settled(false, null) : settled(false, 'Prompt could not be copied.'))),
		)
	}
	return dispatchSessionDelivery(capability, text).pipe(
		Effect.flatMap((acceptance) => {
			if (acceptance.kind === 'rejected') {
				return Effect.succeed(settled(false, `Delivery rejected: ${acceptance.reason}`))
			}
			return Effect.forkDetach(confirmSessionDelivery(acceptance, MESSAGES).pipe(Effect.ignore)).pipe(
				Effect.as(settled(true, null)),
			)
		}),
		Effect.catch((error) => Effect.succeed(settled(false, messageOf(error.cause)))),
		Effect.catchDefect((defect) => Effect.succeed(settled(false, messageOf(defect)))),
	)
}

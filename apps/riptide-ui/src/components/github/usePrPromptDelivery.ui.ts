import type { CheckRowType, PullRequestRowType } from '@humanlayer/streams/pr-status'
import type { ArtifactDeliveryCapability } from '@humanlayer/ui/artifact-viewer-v2'
import { formatCheckPrompt } from '@humanlayer/ui/lib/github/export-check-prompt'
import { Effect } from 'effect'

import {
	confirmSessionDelivery,
	copySessionDelivery,
	dispatchSessionDelivery,
} from '@/components/comment-delivery/useSessionDelivery.ui'

import { groupChecks } from './check-groups'

// `usePrPromptDelivery({ sessionId, pullRequest, checks })` as a progress value, one pure request step and one Effect.
//   kind:     `sessionDeliveryCapabilityStream(sessionId ?? undefined)` from `useSessionDeliveryCapability.ui`; the
//             hook's `kind` is `capability.kind`.
//   sendChecks(selection): `const step = requestPrPromptSend(progress, { pullRequest, checks, selection })`; put
//             `step.progress` in the Model and, when `step.text` is not null, run
//             `sendPrPrompt({ capability, text: step.text })`; put its result in the Model.
//   the value: `prPromptDeliveryViewOf(progress, sessionId, capability.kind)`; null without a session.

/** Which checks a send is about: every failing one, or the ones named. */
export type CheckSelection = readonly string[] | null

export const MESSAGES = {
	sent: 'The failing checks have been sent to the agent.',
	queued: 'Agent is currently working. The failing checks have been queued.',
	copied: 'Prompt copied. Paste it into a session to fix the checks.',
} as const

export const selectFailing = (checks: readonly CheckRowType[], selection: CheckSelection): CheckRowType[] => {
	const failing = groupChecks(checks).failed
	if (selection === null) return failing
	const wanted = new Set(selection)
	return failing.filter((check) => wanted.has(check.name))
}

export type PrPromptDeliveryKind = ArtifactDeliveryCapability['kind']

export interface PrPromptDeliveryProgress {
	readonly pending: boolean
	/** The selection being sent, so the control that was pressed can say so. */
	readonly pendingSelection: CheckSelection | undefined
	readonly error: string | null
}

export const idlePrPromptDelivery: PrPromptDeliveryProgress = {
	pending: false,
	pendingSelection: undefined,
	error: null,
}

export const NOTHING_FAILING = 'Nothing is failing on the current commit any more.'

// The hook's `sendChecks`, up to the point it hands the text over. A send while one is pending changes nothing.
export const requestPrPromptSend = (
	progress: PrPromptDeliveryProgress,
	input: {
		readonly pullRequest: PullRequestRowType | null
		readonly checks: readonly CheckRowType[]
		readonly selection: CheckSelection
	},
): { readonly progress: PrPromptDeliveryProgress; readonly text: string | null } => {
	if (progress.pending) {
		return { progress, text: null }
	}
	const { pullRequest, checks, selection } = input
	const selected = selectFailing(checks, selection)
	if (pullRequest === null || selected.length === 0) {
		return { progress: { ...progress, error: NOTHING_FAILING }, text: null }
	}
	return {
		progress: { pending: true, pendingSelection: selection, error: null },
		text: formatCheckPrompt({ pullRequest, checks: selected }),
	}
}

const settled = (error: string | null): PrPromptDeliveryProgress => ({
	pending: false,
	pendingSelection: undefined,
	error,
})

// Past acceptance the agent has the prompt, and a sync confirmation that fails afterwards would otherwise
// contradict the toast that already reported it: only a failure before acceptance is an error.
export const sendPrPrompt = (input: {
	readonly capability: ArtifactDeliveryCapability
	readonly text: string
}): Effect.Effect<PrPromptDeliveryProgress> => {
	const { capability, text } = input
	if (capability.kind === 'copy') {
		return copySessionDelivery(text, MESSAGES).pipe(
			Effect.map((copied) => settled(copied ? null : 'Prompt could not be copied.')),
		)
	}
	return dispatchSessionDelivery(capability, text).pipe(
		Effect.flatMap((acceptance) => {
			if (acceptance.kind === 'rejected') {
				return Effect.succeed(settled(`Delivery rejected: ${acceptance.reason}`))
			}
			return confirmSessionDelivery(acceptance, MESSAGES).pipe(Effect.ignore, Effect.as(settled(null)))
		}),
		Effect.catch(() => Effect.succeed(settled('Prompt could not be delivered.'))),
		Effect.catchDefect(() => Effect.succeed(settled('Prompt could not be delivered.'))),
	)
}

export interface PrPromptDeliveryView {
	/** `copy` when no agent can take the prompt right now: the control copies it instead. */
	readonly kind: PrPromptDeliveryKind
	readonly pending: boolean
	readonly pendingSelection: CheckSelection | undefined
	readonly error: string | null
}

// The hook's value, without `sendChecks`: null without a session, as on a task page, where there is none to send to.
export const prPromptDeliveryViewOf = (
	progress: PrPromptDeliveryProgress,
	sessionId: string | null,
	kind: PrPromptDeliveryKind,
): PrPromptDeliveryView | null => (sessionId === null ? null : { kind, ...progress })

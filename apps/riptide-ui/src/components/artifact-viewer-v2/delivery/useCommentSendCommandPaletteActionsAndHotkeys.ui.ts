import type {
	ArtifactDeliveryCapability,
	ArtifactDeliveryMode,
	ProjectedCommentThread,
} from '@humanlayer/ui/artifact-viewer-v2'
import { Effect, type Stream } from 'effect'
import { CircleCheckBig, Clipboard, MessageSquareText } from 'lucide'
import { toast } from 'sonner'

import { type HotkeyPress, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import type { HotkeyScope } from '@/hooks/hotkeys/scopes'
import {
	PaletteIcon,
	SEND_ALL_COMMENTS_AND_RESOLVE_ID,
	SEND_ALL_COMMENTS_ID,
	type SessionPaletteAction,
} from '@/hooks/useSessionCommandPaletteActions.ui'
import { hotkeysCatalog } from '@/hotkeysCatalog'

import {
	type ArtifactFeedbackDeliveryOutcome,
	type ArtifactFeedbackDeliveryProgress,
	beginArtifactCommentResolution,
	beginArtifactFeedbackDelivery,
	copyArtifactFeedback,
	deliverArtifactFeedback,
	resolveSentArtifactComments,
} from './useArtifactFeedbackDelivery.ui'
import { bulkArtifactFeedbackExporter } from './useBulkArtifactDelivery.ui'

// `useCommentSendCommandPaletteActionsAndHotkeys(...)` as functions the owner of the bulk delivery calls. The hook's
// state is three values in the owner's Model:
//   - `mode`: `deliveryModeStream()` (`@/components/comment-delivery/useDeliveryPreference.ui`); `setMode` is `setDeliveryMode(mode)` in a Command.
//   - `progress`: an `ArtifactFeedbackDeliveryProgress`, initially `idleArtifactFeedbackDelivery`; put the `progress` of each
//     step below in the Model, run its `run` (when not null) as a Command and put `settleArtifactFeedbackDelivery(outcome)` back.
//   - `resolvingAll`: a boolean, set by `canResolveAllComments` and cleared when `resolveAllArtifactComments` ends.
// The model the React hook returned is then `{ capability, mode, count: threads.length, pending: progress.pending,
// error: progress.error, setMode, execute, copy, resolveSentComments }`; `ArtifactBulkDelivery` takes its fields flat.
//   Palette: `commentSendPaletteActions(...)`, registered one token per `COMMENT_SEND_PALETTE_ACTION_IDS` entry while its
//   `action.enabled` is not `false`, as `useSessionCommandPaletteActions.ui` documents.
//   Hotkey: `commentSendHotkeyEnabled(...) && Subscription.make('send-comments', [scopes], ...commentSendHotkeyStream(scopes))`,
//   whose press is answered by `executeCommentSend(progress, input, mode)` with the Model's `mode`.

// The hook's `resolveBatch` is the caller's batch resolver as an Effect: it fails when the comments could not be resolved.
export interface CommentSendInput<E = never> {
	readonly artifactId: string
	readonly fileName: string
	readonly threads: readonly ProjectedCommentThread[]
	readonly capability: ArtifactDeliveryCapability
	readonly resolveBatch: (input: {
		readonly artifactId: string
		readonly rootCommentIds: string[]
	}) => Effect.Effect<unknown, E>
}

export interface CommentSendStep {
	readonly progress: ArtifactFeedbackDeliveryProgress
	/** Null when nothing runs: the Model's progress is already the answer. */
	readonly run: Effect.Effect<ArtifactFeedbackDeliveryOutcome> | null
}

const unchanged = (progress: ArtifactFeedbackDeliveryProgress): CommentSendStep => ({ progress, run: null })

// `execute(mode)`: nothing while pending; a copy-only capability copies; any other delivers.
export const executeCommentSend = <E>(
	progress: ArtifactFeedbackDeliveryProgress,
	input: CommentSendInput<E>,
	mode: ArtifactDeliveryMode,
): CommentSendStep => {
	if (progress.pending) {
		return unchanged(progress)
	}
	const { artifactId, fileName, threads, capability, resolveBatch } = input
	return {
		progress: beginArtifactFeedbackDelivery(),
		run: deliverArtifactFeedback({
			artifactId,
			capability,
			mode,
			exportFeedback: bulkArtifactFeedbackExporter({ artifactId, fileName, threads }),
			resolveBatch,
		}),
	}
}

// `copy()`.
export const copyComments = <E>(
	progress: ArtifactFeedbackDeliveryProgress,
	input: CommentSendInput<E>,
): CommentSendStep => {
	if (progress.pending) {
		return unchanged(progress)
	}
	const { artifactId, fileName, threads } = input
	return {
		progress: beginArtifactFeedbackDelivery(),
		run: copyArtifactFeedback(bulkArtifactFeedbackExporter({ artifactId, fileName, threads })),
	}
}

// The hook's `resolveSentComments`: `null` unless a delivery went out and its comments could not be resolved.
export const canResolveSentComments = (progress: ArtifactFeedbackDeliveryProgress): boolean =>
	progress.recoveryRootIds !== null

export const resolveSentComments = <E>(
	progress: ArtifactFeedbackDeliveryProgress,
	input: Pick<CommentSendInput<E>, 'artifactId' | 'resolveBatch'>,
): CommentSendStep => {
	const { recoveryRootIds } = progress
	if (recoveryRootIds === null || progress.pending) {
		return unchanged(progress)
	}
	return {
		progress: beginArtifactCommentResolution(progress),
		run: resolveSentArtifactComments({
			artifactId: input.artifactId,
			recoveryRootIds,
			resolveBatch: input.resolveBatch,
		}),
	}
}

// `resolveAll()` starts only when none is running and there are threads.
export const canResolveAllComments = (resolvingAll: boolean, threads: readonly ProjectedCommentThread[]): boolean =>
	!resolvingAll && threads.length > 0

// The body of the Command that resolves every open thread; it never fails, so the owner clears `resolvingAll` when it ends.
export const resolveAllArtifactComments = <E>(
	input: Pick<CommentSendInput<E>, 'artifactId' | 'threads' | 'resolveBatch'>,
): Effect.Effect<void> => {
	const failed = Effect.sync(() => {
		toast.error('Failed to resolve all comments', { duration: 5000, closeButton: true })
	})
	return input
		.resolveBatch({ artifactId: input.artifactId, rootCommentIds: input.threads.map((thread) => thread.root.id) })
		.pipe(
			Effect.asVoid,
			Effect.catch(() => failed),
			Effect.catchDefect(() => failed),
		)
}

// `useHotkeys('alt+c', ...)`: declare the Subscription only while this holds. The press is answered only while
// `!progress.pending && threads.length > 0`, then as `executeCommentSend(progress, input, mode)`.
export const commentSendHotkeyEnabled = (input: {
	readonly enabled?: boolean | undefined
	readonly threadCount: number
}): boolean => (input.enabled ?? true) && input.threadCount > 0

export const commentSendHotkeyStream = (hotkeyScopes: readonly HotkeyScope[]): Stream.Stream<HotkeyPress> =>
	hotkeyStream('alt+c', { scopes: hotkeyScopes, preventDefault: true })

const sendIcon = PaletteIcon.Lucide({ name: 'MessageSquareText', node: MessageSquareText })

// The ids of the three actions, in registration order, for the owner's tokens.
export const COMMENT_SEND_PALETTE_ACTION_IDS = [
	SEND_ALL_COMMENTS_ID,
	SEND_ALL_COMMENTS_AND_RESOLVE_ID,
	'resolve-all-artifact-comments',
] as const

// The three palette actions the hook registered, in order. `send`, `copy`, `sendAndResolve` and `resolveAll` are the
// callbacks that send the owner's messages; `pending` is `progress.pending`.
export const commentSendPaletteActions = (input: {
	readonly enabled?: boolean | undefined
	readonly capability: ArtifactDeliveryCapability
	readonly threadCount: number
	readonly pending: boolean
	readonly resolvingAll: boolean
	readonly send: () => void
	readonly copy: () => void
	readonly sendAndResolve: () => void
	readonly resolveAll: () => void
}): ReadonlyArray<SessionPaletteAction> => {
	const enabled = input.enabled ?? true
	const copyOnly = input.capability.kind === 'copy'
	return [
		{
			action: {
				id: SEND_ALL_COMMENTS_ID,
				label: copyOnly ? 'Copy All Comments for Agent' : 'Send All Comments to Agent',
				shortcut: hotkeysCatalog.artifacts.shortcuts.sendComments.display,
				enabled: enabled && input.threadCount > 0 && !input.pending,
				onSelect: copyOnly ? input.copy : input.send,
			},
			icon: copyOnly ? PaletteIcon.Lucide({ name: 'Clipboard', node: Clipboard }) : sendIcon,
		},
		{
			action: {
				id: SEND_ALL_COMMENTS_AND_RESOLVE_ID,
				label: 'Send All Comments to Agent and Resolve',
				enabled: enabled && !copyOnly && input.threadCount > 0 && !input.pending,
				onSelect: input.sendAndResolve,
			},
			icon: sendIcon,
		},
		{
			action: {
				id: 'resolve-all-artifact-comments',
				label: 'Resolve All Comments',
				enabled: enabled && input.threadCount > 0 && !input.resolvingAll,
				onSelect: input.resolveAll,
			},
			icon: PaletteIcon.Lucide({ name: 'CircleCheckBig', node: CircleCheckBig }),
		},
	]
}

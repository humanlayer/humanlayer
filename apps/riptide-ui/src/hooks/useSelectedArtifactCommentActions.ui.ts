import { formatAllThreadsForLlm, RESOLVED_COMMENTS_NOTE } from '@humanlayer/ui/lib/comment-utils'
import { Effect } from 'effect'

import { useSessionInputStore } from './stores/sessionInputStore'
import { resolveAllComments as resolveAllCommentsForArtifact } from './useCommentActions.ui'
import type { OrgMember } from './useOrgMembers.ui'
import type { SelectedArtifactCommentsResult } from './useSelectedArtifactComments.ui'

// `useSelectedArtifactCommentActions()` as pure functions and Command bodies. The owner's Model holds what the hook
// read: `selectedArtifactComments(...)` (`./useSelectedArtifactComments.ui`, run in `view` over the three
// Subscriptions that file documents) and `orgMembersStream()` (`./useOrgMembers.ui`, `opaque<OrgMembersState>()`).
// `selectedArtifactCommentActions(input)` is the hook's return value; `sendAll`, `sendAllAndResolve` and
// `resolveAllSelectedComments` are the three functions that act, as Commands.

export interface SelectedArtifactCommentActionsResult {
	artifactFilename: string | null
	/** Whether there are comments that can be sent */
	canSendAll: boolean
	/** Number of unresolved comment threads */
	unresolvedCount: number
}

export interface SelectedArtifactCommentActionsInput {
	readonly comments: SelectedArtifactCommentsResult
	readonly membersMap: ReadonlyMap<string, OrgMember>
}

const userLookupOf = (membersMap: ReadonlyMap<string, OrgMember>) => {
	const map = new Map<string, { displayName?: string }>()
	for (const [id, member] of membersMap) {
		map.set(id, {
			displayName: [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email,
		})
	}
	return map
}

// The hook's `getFormattedComments`.
export const getFormattedComments = (input: SelectedArtifactCommentActionsInput): string | null => {
	const { unresolvedThreads, artifactFilename } = input.comments
	if (unresolvedThreads.length === 0) {
		return null
	}
	return formatAllThreadsForLlm({
		threads: unresolvedThreads,
		artifactFilename: artifactFilename ?? undefined,
		userLookup: userLookupOf(input.membersMap),
	})
}

// The hook's `getFormattedCommentsWithResolvedNote`.
export const getFormattedCommentsWithResolvedNote = (input: SelectedArtifactCommentActionsInput): string | null => {
	const formatted = getFormattedComments(input)
	if (!formatted) {
		return null
	}
	return formatted.replace('</comments>', `\n\n${RESOLVED_COMMENTS_NOTE}\n</comments>`)
}

// The hook's return value, without the functions that act.
export const selectedArtifactCommentActions = (
	input: SelectedArtifactCommentActionsInput,
): SelectedArtifactCommentActionsResult => ({
	artifactFilename: input.comments.artifactFilename,
	canSendAll: input.comments.unresolvedThreads.length > 0,
	unresolvedCount: input.comments.unresolvedThreads.length,
})

// The hook's `resolveAllComments`.
export const resolveAllSelectedComments = (input: SelectedArtifactCommentActionsInput): Effect.Effect<void> => {
	const { artifactId, unresolvedThreads } = input.comments
	if (!artifactId || unresolvedThreads.length === 0) {
		return Effect.void
	}
	return resolveAllCommentsForArtifact(artifactId)
}

// The hook's `sendAll`: appends to the session editor, when one registered its handler.
export const sendAll = (input: SelectedArtifactCommentActionsInput): Effect.Effect<void> =>
	Effect.sync(() => {
		const formatted = getFormattedComments(input)
		const appendToEditor = useSessionInputStore.getState().appendToEditor
		if (!formatted || !appendToEditor) {
			return
		}
		appendToEditor(formatted)
	})

// The hook's `sendAllAndResolve`.
export const sendAllAndResolve = (input: SelectedArtifactCommentActionsInput): Effect.Effect<void> =>
	Effect.suspend(() => {
		const formatted = getFormattedCommentsWithResolvedNote(input)
		const appendToEditor = useSessionInputStore.getState().appendToEditor
		if (!formatted || !appendToEditor) {
			return Effect.void
		}
		appendToEditor(formatted)
		return resolveAllSelectedComments(input)
	})

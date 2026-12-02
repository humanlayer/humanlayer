import type { CreateDiffCommentInput } from '@humanlayer/riptide-api-contract/api/diff-comments/create'
import type { DeleteDiffCommentInput } from '@humanlayer/riptide-api-contract/api/diff-comments/delete'
import type { EditDiffCommentInput } from '@humanlayer/riptide-api-contract/api/diff-comments/edit'
import type { ReplyDiffCommentInput } from '@humanlayer/riptide-api-contract/api/diff-comments/reply'
import type { ResolveDiffCommentInput } from '@humanlayer/riptide-api-contract/api/diff-comments/resolve'
import { Effect } from 'effect'
import { toast } from 'sonner'

export type DiffCommentDeliveryMode = 'send' | 'send-and-resolve'

export function payloadSummary(input: unknown): string {
	return JSON.stringify(input, null, 2)
}

export function isRejected(contentText: string): boolean {
	return contentText.trimStart().toLowerCase().startsWith('[reject]')
}

// `useDiffCommentInteractionCallbacks()` as Command bodies: each returns an Effect that toasts as the hook's callback
// did. `createDiffComment`, `replyToDiffComment` and `editDiffComment` resolve to whether the write was accepted.
const acceptWrite = (action: string, input: { contentText: string }): Effect.Effect<boolean> =>
	Effect.sync(() => {
		if (isRejected(input.contentText)) {
			toast.error(`${action} rejected`, { description: payloadSummary(input) })
			return false
		}
		toast.success(`${action} accepted`, { description: payloadSummary(input) })
		return true
	})

export const createDiffComment = (input: CreateDiffCommentInput): Effect.Effect<boolean> =>
	acceptWrite('Create diff comment', input)

export const replyToDiffComment = (input: ReplyDiffCommentInput): Effect.Effect<boolean> =>
	acceptWrite('Reply to diff comment', input)

export const editDiffComment = (input: EditDiffCommentInput): Effect.Effect<boolean> =>
	acceptWrite('Edit diff comment', input)

export const removeDiffComment = (input: DeleteDiffCommentInput): Effect.Effect<void> =>
	Effect.sync(() => {
		toast.success('Delete diff comment accepted', { description: payloadSummary(input) })
	})

export const resolveDiffComment = (input: ResolveDiffCommentInput): Effect.Effect<void> =>
	Effect.sync(() => {
		toast.success(input.isResolved ? 'Resolve diff thread accepted' : 'Reopen diff thread accepted', {
			description: payloadSummary(input),
		})
	})

export const deliverDiffThread = (input: {
	rootCommentId: string
	mode: DiffCommentDeliveryMode
}): Effect.Effect<void> =>
	Effect.sync(() => {
		toast.success('Thread delivery callback', { description: payloadSummary(input) })
	})

export const deliverAllDiffThreads = (input: {
	taskId: string
	rootCommentIds: readonly string[]
	mode: DiffCommentDeliveryMode
}): Effect.Effect<void> =>
	Effect.sync(() => {
		toast.success('Bulk delivery callback', { description: payloadSummary(input) })
	})

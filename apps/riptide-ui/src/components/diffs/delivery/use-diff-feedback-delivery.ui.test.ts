import type { ProjectedDiffThread } from '@humanlayer/ui/lib/diff-review/project-diff-comments'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
	beginDiffCommentResolution,
	beginDiffFeedbackDelivery,
	diffFeedbackDeliveryViewOf,
	idleDiffFeedbackDelivery,
	openDiffThreadsOf,
	resolveSentDiffComments,
	settleDiffFeedbackDelivery,
} from './use-diff-feedback-delivery.ui'

const thread = (id: string, root: { is_deleted: boolean; is_resolved: boolean }): ProjectedDiffThread =>
	// SAFETY: a stand-in: the port reads only `root.id`, `root.is_deleted` and `root.is_resolved`.
	({ root: { id, ...root } }) as ProjectedDiffThread

describe('diff feedback delivery progress', () => {
	it('does not start while another operation is pending', () => {
		expect(beginDiffFeedbackDelivery({ ...idleDiffFeedbackDelivery, pending: true })).toBeNull()
		expect(beginDiffFeedbackDelivery(idleDiffFeedbackDelivery)).toEqual({
			pending: true,
			error: null,
			recoveryRootIds: null,
		})
	})

	it('resolves sent comments only with ids and nothing pending', () => {
		expect(beginDiffCommentResolution(idleDiffFeedbackDelivery)).toBeNull()
		const recovering = { pending: false, error: 'x', recoveryRootIds: ['c1'] }
		expect(beginDiffCommentResolution({ ...recovering, pending: true })).toBeNull()
		expect(beginDiffCommentResolution(recovering)).toEqual({ ...recovering, pending: true })
	})

	it('settles on what the outcome carries', () => {
		expect(
			settleDiffFeedbackDelivery({
				result: { kind: 'delivered-resolution-failed', rootCommentIds: ['c1'] },
				error: 'Sent, but diff comments could not be resolved.',
				recoveryRootIds: ['c1'],
			}),
		).toEqual({ pending: false, error: 'Sent, but diff comments could not be resolved.', recoveryRootIds: ['c1'] })
	})
})

describe('openDiffThreadsOf', () => {
	it('drops deleted and resolved threads', () => {
		const threads = [
			thread('open', { is_deleted: false, is_resolved: false }),
			thread('resolved', { is_deleted: false, is_resolved: true }),
			thread('deleted', { is_deleted: true, is_resolved: false }),
		]
		expect(openDiffThreadsOf(threads).map((candidate) => candidate.root.id)).toEqual(['open'])
	})

	it('counts the open threads in the view', () => {
		const view = diffFeedbackDeliveryViewOf({
			capability: { kind: 'copy' },
			mode: 'send',
			openThreads: [thread('open', { is_deleted: false, is_resolved: false })],
			progress: { pending: false, error: null, recoveryRootIds: ['c1'] },
		})
		expect(view).toEqual({
			capability: { kind: 'copy' },
			mode: 'send',
			count: 1,
			pending: false,
			error: null,
			hasRecovery: true,
		})
	})
})

describe('resolveSentDiffComments', () => {
	it('keeps the ids when the batch cannot be resolved', async () => {
		// No app bridge is published here, so the resolve fails as a rejected request does.
		const outcome = await Effect.runPromise(resolveSentDiffComments({ taskId: 't1', rootCommentIds: ['c1'] }))
		expect(outcome).toEqual({
			result: { kind: 'delivered-resolution-failed', rootCommentIds: ['c1'] },
			error: 'Sent, but diff comments could not be resolved.',
			recoveryRootIds: ['c1'],
		})
	})
})

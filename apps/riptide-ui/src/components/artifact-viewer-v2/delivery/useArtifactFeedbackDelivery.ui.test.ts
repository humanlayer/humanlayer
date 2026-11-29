import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
	beginArtifactCommentResolution,
	beginArtifactFeedbackDelivery,
	copyArtifactFeedback,
	deliverArtifactFeedback,
	idleArtifactFeedbackDelivery,
	resolveSentArtifactComments,
	settleArtifactFeedbackDelivery,
} from './useArtifactFeedbackDelivery.ui'

describe('artifact feedback delivery progress', () => {
	it('starts a delivery from a clean slate and keeps the recovery on a resolution', () => {
		const recovering = {
			pending: false,
			error: 'Sent, but comments could not be resolved.',
			recoveryRootIds: ['c1'],
		}
		expect(beginArtifactFeedbackDelivery()).toEqual({ pending: true, error: null, recoveryRootIds: null })
		expect(beginArtifactCommentResolution(recovering)).toEqual({ ...recovering, pending: true })
	})

	it('settles on what the outcome carries', () => {
		expect(
			settleArtifactFeedbackDelivery({ result: { kind: 'copied' }, error: null, recoveryRootIds: null }),
		).toEqual(idleArtifactFeedbackDelivery)
	})
})

describe('copyArtifactFeedback', () => {
	it('fails visibly when there is nothing to copy', async () => {
		const outcome = await Effect.runPromise(copyArtifactFeedback(() => null))
		expect(outcome).toEqual({
			result: { kind: 'failed', message: 'There is no open feedback to copy.' },
			error: 'There is no open feedback to copy.',
			recoveryRootIds: null,
		})
	})

	it('settles as a failure when exporting throws, so pending cannot stick', async () => {
		const outcome = await Effect.runPromise(
			copyArtifactFeedback(() => {
				throw new Error('boom')
			}),
		)
		expect(outcome.result).toEqual({ kind: 'failed', message: 'Feedback could not be copied.' })
	})
})

describe('deliverArtifactFeedback', () => {
	const resolveBatch = () => Effect.void

	it('says there is nothing to deliver for a send capability', async () => {
		const outcome = await Effect.runPromise(
			deliverArtifactFeedback({
				artifactId: 'a1',
				capability: { kind: 'send', sessionId: 's1' },
				mode: 'send',
				exportFeedback: () => null,
				resolveBatch,
			}),
		)
		expect(outcome.error).toBe('There is no open feedback to deliver.')
	})

	it('copies for a copy-only capability', async () => {
		const outcome = await Effect.runPromise(
			deliverArtifactFeedback({
				artifactId: 'a1',
				capability: { kind: 'copy' },
				mode: 'send',
				exportFeedback: () => null,
				resolveBatch,
			}),
		)
		expect(outcome.error).toBe('There is no open feedback to copy.')
	})
})

describe('resolveSentArtifactComments', () => {
	it('clears the recovery once the batch resolves', async () => {
		const outcome = await Effect.runPromise(
			resolveSentArtifactComments({ artifactId: 'a1', recoveryRootIds: ['c1'], resolveBatch: () => Effect.void }),
		)
		expect(outcome).toEqual({ result: { kind: 'delivered-and-resolved' }, error: null, recoveryRootIds: null })
	})

	it('keeps the ids when the batch fails', async () => {
		const outcome = await Effect.runPromise(
			resolveSentArtifactComments({
				artifactId: 'a1',
				recoveryRootIds: ['c1'],
				resolveBatch: () => Effect.fail(new Error('no')),
			}),
		)
		expect(outcome).toEqual({
			result: { kind: 'delivered-resolution-failed', rootCommentIds: ['c1'] },
			error: 'Sent, but comments could not be resolved.',
			recoveryRootIds: ['c1'],
		})
	})
})

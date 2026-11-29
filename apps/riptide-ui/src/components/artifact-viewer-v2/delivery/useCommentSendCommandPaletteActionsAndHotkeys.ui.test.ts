import type { ProjectedCommentThread } from '@humanlayer/ui/artifact-viewer-v2'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { idleArtifactFeedbackDelivery } from './useArtifactFeedbackDelivery.ui'
import {
	canResolveAllComments,
	canResolveSentComments,
	COMMENT_SEND_PALETTE_ACTION_IDS,
	commentSendHotkeyEnabled,
	commentSendPaletteActions,
	copyComments,
	executeCommentSend,
	resolveAllArtifactComments,
	resolveSentComments,
} from './useCommentSendCommandPaletteActionsAndHotkeys.ui'

// SAFETY: these tests read only the root id of a thread.
const thread = (id: string) => ({ root: { id } }) as ProjectedCommentThread

const input = {
	artifactId: 'a1',
	fileName: 'plan.md',
	threads: [thread('t1'), thread('t2')],
	capability: { kind: 'send', sessionId: 's1' } as const,
	resolveBatch: () => Effect.void,
}

const palette = (changes: Partial<Parameters<typeof commentSendPaletteActions>[0]> = {}) =>
	commentSendPaletteActions({
		capability: input.capability,
		threadCount: 2,
		pending: false,
		resolvingAll: false,
		send: () => {},
		copy: () => {},
		sendAndResolve: () => {},
		resolveAll: () => {},
		...changes,
	})

describe('comment send delivery steps', () => {
	it('starts a delivery from idle and runs it', () => {
		const step = executeCommentSend(idleArtifactFeedbackDelivery, input, 'send')
		expect(step.progress).toEqual({ pending: true, error: null, recoveryRootIds: null })
		expect(step.run).not.toBeNull()
	})

	it('changes nothing while a delivery is pending', () => {
		const pending = { pending: true, error: null, recoveryRootIds: null }
		expect(executeCommentSend(pending, input, 'send')).toEqual({ progress: pending, run: null })
		expect(copyComments(pending, input)).toEqual({ progress: pending, run: null })
	})

	it('resolves the sent comments only after a failed resolution left their ids', () => {
		expect(canResolveSentComments(idleArtifactFeedbackDelivery)).toBe(false)
		expect(resolveSentComments(idleArtifactFeedbackDelivery, input).run).toBeNull()
		const recovering = {
			pending: false,
			error: 'Sent, but comments could not be resolved.',
			recoveryRootIds: ['t1'],
		}
		expect(canResolveSentComments(recovering)).toBe(true)
		const step = resolveSentComments(recovering, input)
		expect(step.progress).toEqual({ ...recovering, pending: true })
		expect(step.run).not.toBeNull()
	})
})

describe('resolve all', () => {
	it('starts only with threads and none running', () => {
		expect(canResolveAllComments(false, input.threads)).toBe(true)
		expect(canResolveAllComments(true, input.threads)).toBe(false)
		expect(canResolveAllComments(false, [])).toBe(false)
	})

	it('hands the root ids to the resolver and survives its failure', async () => {
		const seen: string[][] = []
		await Effect.runPromise(
			resolveAllArtifactComments({
				...input,
				resolveBatch: ({ rootCommentIds }) => {
					seen.push(rootCommentIds)
					return Effect.fail('nope')
				},
			}),
		)
		expect(seen).toEqual([['t1', 't2']])
	})
})

describe('comment send palette actions and hotkey', () => {
	it('registers the three actions in order', () => {
		expect(palette().map(({ action }) => action.id)).toEqual([...COMMENT_SEND_PALETTE_ACTION_IDS])
	})

	it('enables the actions on threads and what is pending', () => {
		expect(palette().map(({ action }) => action.enabled)).toEqual([true, true, true])
		expect(palette({ pending: true }).map(({ action }) => action.enabled)).toEqual([false, false, true])
		expect(palette({ resolvingAll: true }).map(({ action }) => action.enabled)).toEqual([true, true, false])
		expect(palette({ threadCount: 0 }).map(({ action }) => action.enabled)).toEqual([false, false, false])
		expect(palette({ enabled: false }).map(({ action }) => action.enabled)).toEqual([false, false, false])
	})

	it('copies for a copy-only capability and offers no send and resolve', () => {
		const [first, second] = palette({ capability: { kind: 'copy' } })
		expect(first?.action.label).toBe('Copy All Comments for Agent')
		expect(first?.icon).toMatchObject({ name: 'Clipboard' })
		expect(second?.action.enabled).toBe(false)
	})

	it('listens for the hotkey only with threads', () => {
		expect(commentSendHotkeyEnabled({ threadCount: 1 })).toBe(true)
		expect(commentSendHotkeyEnabled({ threadCount: 0 })).toBe(false)
		expect(commentSendHotkeyEnabled({ enabled: false, threadCount: 1 })).toBe(false)
	})
})

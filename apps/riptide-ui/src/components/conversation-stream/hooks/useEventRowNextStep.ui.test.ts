import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { describe, expect, it } from 'vitest'

import { eventRowNextStepOf, nextStepLookupOf } from './useEventRowNextStep.ui'

const eventWith = (nextStepSuggestion: ConversationEvent['nextStepSuggestion']): ConversationEvent => ({
	// SAFETY: a stand-in: the port reads only `createdAt` and `nextStepSuggestion`.
	...({} as ConversationEvent),
	createdAt: new Date(1_700_000_000_000),
	nextStepSuggestion,
})

const input = (event: ConversationEvent | null) => ({
	event,
	taskId: 'task-1',
	sessionId: 'session-1',
	targetLabel: 'plan',
	nextStepName: 'Plan',
	isAutoAdvanceEnabled: false,
})

describe('nextStepLookupOf', () => {
	it('looks for nothing without an event', () => {
		expect(nextStepLookupOf(input(null))).toEqual({
			taskId: null,
			targetLabel: null,
			cutoffMs: null,
			excludeSessionId: null,
		})
	})

	it('looks for nothing when the suggestion found no next step', () => {
		expect(nextStepLookupOf(input(eventWith(null))).taskId).toBeNull()
	})
})

describe('eventRowNextStepOf', () => {
	it('offers the sibling session, enabled, with its name', () => {
		expect(
			eventRowNextStepOf({ siblingSessionId: 's2', nextStepName: 'Plan', isAutoAdvanceEnabled: true }),
		).toEqual({ nextStepLabelOverride: 'View Plan', nextStepVariant: 'outline', nextStepDisabled: false })
	})

	it('keeps the default label for a sibling session with no step name', () => {
		expect(
			eventRowNextStepOf({ siblingSessionId: 's2', nextStepName: null, isAutoAdvanceEnabled: false })
				.nextStepLabelOverride,
		).toBeUndefined()
	})

	it('shows auto-advance as a disabled outline button', () => {
		expect(
			eventRowNextStepOf({ siblingSessionId: null, nextStepName: 'Plan', isAutoAdvanceEnabled: true }),
		).toEqual({ nextStepLabelOverride: 'Auto-advancing...', nextStepVariant: 'outline', nextStepDisabled: true })
	})

	it('changes nothing with no sibling and no auto-advance', () => {
		expect(
			eventRowNextStepOf({ siblingSessionId: null, nextStepName: 'Plan', isAutoAdvanceEnabled: false }),
		).toEqual({ nextStepLabelOverride: undefined, nextStepVariant: undefined, nextStepDisabled: false })
	})
})

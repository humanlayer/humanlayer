import { describe, expect, it } from 'vitest'

import { autoAdvanceFlags } from './auto-advance'

describe('autoAdvanceFlags', () => {
	it.each([
		['rpi', 'never', ['autoAdvanceQuestionsToResearch', 'autoAdvanceResearchToDesign']],
		['outline_only', 'never', ['autoAdvanceQuestionsToResearch', 'autoAdvanceResearchToDesign']],
		['prd_tdd', 'now', ['autoAdvanceQuestionsToResearch', 'autoAdvanceResearchToDesign']],
		[
			'outline_only',
			'later',
			['autoAdvanceQuestionsToResearch', 'autoAdvanceResearchToDesign', 'autoAdvanceWorktreeToImplementation'],
		],
		['oneshot', 'later', ['autoAdvanceImplementationToPr']],
		['freeform', 'never', ['autoAdvanceImplementationToPr']],
	] as const)('%s with worktree %s uses %j', (workflow_type, worktree_timing, expected) => {
		expect(autoAdvanceFlags({ workflow_type, worktree_timing })).toEqual(expected)
	})
})

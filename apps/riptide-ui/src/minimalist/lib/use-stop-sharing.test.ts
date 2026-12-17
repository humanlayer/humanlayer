import { describe, expect, it } from 'vitest'

import { shareAgainFailure } from '@/minimalist/lib/use-stop-sharing'

describe('shareAgainFailure', () => {
	it('says a file of the task now has the name, and what to do about it', () => {
		expect(shareAgainFailure('design', ['plan.md', 'design'])).toBe(
			'Could not share design again. This task now has an artifact called design. Rename or delete it, then ask the agent to share design again.',
		)
		expect(shareAgainFailure('design', ['design/board.html'])).toBe(
			'Could not share design again. This task now has its own design folder. Rename or delete it, then ask the agent to share design again.',
		)
	})

	it('falls back to asking the agent when nothing in the task has the name', () => {
		expect(shareAgainFailure('design', ['plan.md', 'designs/board.html'])).toBe(
			'Could not share design again. Ask the agent to share it with this task.',
		)
	})
})

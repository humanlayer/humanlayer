import { expect, it } from 'vitest'

import { failedSetupsKey, workspaceSetupOf } from './workspace-setup.ui'

it('reads a status that could not be read as unknown, and a pending fetch as checking', () => {
	expect(workspaceSetupOf({ data: undefined, isError: true, isFetching: false })).toMatchObject({
		unknown: true,
		checking: false,
		settled: false,
	})
	expect(workspaceSetupOf({ data: undefined, isError: false, isFetching: true })).toMatchObject({
		unknown: false,
		checking: true,
	})
})

it('keys the failed-setup query by its task ids', () => {
	expect(failedSetupsKey(['a', 'b'])).toBe('a,b')
	expect(failedSetupsKey([])).toBe('')
})

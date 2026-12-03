import { describe, expect, it } from 'vitest'

import { workflowOption, workflowOptions } from './task-workflow'

describe('workflow options', () => {
	it('names legacy rpi tasks RPI and lists oneshot only for oneshot tasks', () => {
		expect(workflowOption('rpi').label).toBe('RPI')
		expect(workflowOptions('freeform').map((option) => option.value)).toEqual([
			'freeform',
			'outline_only',
			'prd_tdd',
		])
		expect(workflowOptions('oneshot').map((option) => option.value)).toContain('oneshot')
	})
})

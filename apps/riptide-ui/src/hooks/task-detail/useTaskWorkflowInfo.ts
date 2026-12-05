import type { Task } from '@humanlayer/db/tables/tasks'

import { getVisibleAutoAdvanceToggles } from '@/lib/workflow-auto-advance'
import { getWorkflowPhases } from '@/lib/workflow-phases'

// `useTaskWorkflowInfo`: derive in `view` or `update` from the task's two fields; there is nothing to memoise.
export const taskWorkflowInfo = (task: Pick<Task, 'workflow_type' | 'worktree_timing'> | undefined) => {
	const workflowType = task?.workflow_type ?? null
	const worktreeTiming = task?.worktree_timing ?? null

	const workflowPhases = getWorkflowPhases(workflowType, worktreeTiming)
	const visibleAutoAdvanceToggles = getVisibleAutoAdvanceToggles(workflowType, worktreeTiming)

	const skipsDeferredWorktree = worktreeTiming === 'now' || worktreeTiming === 'never'
	// The persisted setting is still named plan-to-worktree, but the UI presents
	// the product behavior: auto-advance after plan to whichever next phase the task timing selects.
	const planAutoAdvanceLabel = skipsDeferredWorktree ? 'Plan → Implementation' : 'Plan → Worktree'
	const planAutoAdvanceTitle = skipsDeferredWorktree
		? 'Automatically launch implementation when plan session completes'
		: 'Automatically set up worktree when plan session completes'

	return { workflowPhases, visibleAutoAdvanceToggles, planAutoAdvanceLabel, planAutoAdvanceTitle }
}

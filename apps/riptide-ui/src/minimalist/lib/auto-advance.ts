import type { Task } from '@humanlayer/db/tables/tasks'
import type { TaskAutoAdvanceFlags } from '@humanlayer/schemas/effect/taskconfiguration'

import { projectTaskAutoAdvanceFlags } from '@/modules/launcher-v3/launcher-v3-workflow'

type Flag = keyof TaskAutoAdvanceFlags

export const HAND_OFFS: Record<Flag, (prd: boolean) => string> = {
	autoAdvanceQuestionsToResearch: () => 'questions → research',
	autoAdvanceResearchToDesign: (prd) => (prd ? 'research → PRD' : 'research → design'),
	autoAdvancePlanToWorktree: () => 'plan → worktree',
	autoAdvanceWorktreeToImplementation: () => 'worktree → implementation',
	autoAdvanceImplementationToPr: () => 'implementation → PR',
}

/**
 * The hand-offs the task's workflow runs through, by the same rule the standard launcher uses for
 * its one auto-advance switch: questions → research → design (or PRD), and the worktree when it is
 * set up later, for guided workflows; implementation → PR for small and freeform ones.
 */
export function autoAdvanceFlags(task: Pick<Task, 'workflow_type' | 'worktree_timing'>): Flag[] {
	// Older tasks say `rpi`; the launcher now calls the same guided workflow `outline_only`.
	const workflowType = task.workflow_type === 'rpi' ? 'outline_only' : task.workflow_type
	const flags = projectTaskAutoAdvanceFlags({ workflowType, autoAdvance: true }, task.worktree_timing)
	return (Object.keys(flags) as Flag[]).filter((flag) => flags[flag])
}

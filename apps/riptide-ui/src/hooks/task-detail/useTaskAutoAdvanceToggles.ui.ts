import { toast } from 'sonner'

import type { TaskDetailTask } from '@/hooks/task-detail/useTaskDetailData.ui'
import type { taskSettingsActionsOf } from '@/hooks/useTaskSettings.ui'
import { captureException } from '@/integrations/sentry/sentry'

type UpdateAutoAdvance = ReturnType<typeof taskSettingsActionsOf>['updateAutoAdvance']
type AutoAdvanceField = keyof Omit<Parameters<UpdateAutoAdvance>[0], 'taskId'>

// `useTaskAutoAdvanceToggles`: each handler optimistically updates the setting and toasts on failure. Call a handler inside a Command (`Effect.sync`), never in `update` or `view`.
export const taskAutoAdvanceToggles = ({
	task,
	updateAutoAdvance,
}: {
	task: TaskDetailTask | undefined
	updateAutoAdvance: UpdateAutoAdvance
}) => {
	const makeToggle = (field: AutoAdvanceField) => (checked: boolean) => {
		if (!task) {
			return
		}
		const transaction = updateAutoAdvance({
			taskId: task.id,
			[field]: checked,
			// SAFETY: `field` names one of the update's own optional boolean keys.
		} as Parameters<UpdateAutoAdvance>[0])
		transaction.isPersisted.promise.catch((error) => {
			toast.error('Failed to update auto-advance setting')
			captureException(error, { extra: { action: 'updateAutoAdvance', taskId: task.id } })
		})
	}

	return {
		handleAutoAdvanceToggle: makeToggle('autoAdvanceQuestionsToResearch'),
		handleResearchToDesignToggle: makeToggle('autoAdvanceResearchToDesign'),
		handlePlanToWorktreeToggle: makeToggle('autoAdvancePlanToWorktree'),
		handleWorktreeToImplementationToggle: makeToggle('autoAdvanceWorktreeToImplementation'),
		handleImplementationToPrToggle: makeToggle('autoAdvanceImplementationToPr'),
	}
}

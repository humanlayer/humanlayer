import type { CreatedWithExperimentFlags } from '@humanlayer/riptide-api-contract/api/tasks/experiment-flags'
import type { ResolvedTaskWorkflowType } from '@humanlayer/schemas/effect/taskconfiguration'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import type { ExistingTaskDraft } from '@/components/NewTaskFormV2'

import { TaskCreationDesktopExperience as TaskCreationDesktopExperienceUi } from './TaskCreationDesktopExperience.ui'

export interface TaskCreationDesktopExperienceProps {
	createdWithExperimentFlags: CreatedWithExperimentFlags
	name?: string
	slug?: string
	prompt?: string
	model?: string
	permissionsMode?: 'default' | 'accept_edits' | 'auto' | 'bypass'
	initialWorkflow?: ResolvedTaskWorkflowType
	showWorkflow?: boolean
	initialProjectId?: string
	draftId?: string
	existingDraft?: ExistingTaskDraft
}

export function TaskCreationDesktopExperience(props: TaskCreationDesktopExperienceProps) {
	return (
		<Island
			component={TaskCreationDesktopExperienceUi}
			props={props}
			islandKey="task-creation-desktop-experience"
		/>
	)
}

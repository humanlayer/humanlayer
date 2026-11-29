import { storeStream } from '@humanlayer/ui/effect-ui/store'
import type { Stream } from 'effect'

import type { WorkflowSelectorPresentation } from '@/modules/launcher-v3/launcher-v3-workflow'

import { latestAssignment, subscribe } from './workflow-selector-assignment'

// `useWorkflowSelectorPresentation(userId)`: pipe into a Subscription keyed on `userId` (null for no user).
export const workflowSelectorPresentationStream = (
	userId: string | null,
): Stream.Stream<WorkflowSelectorPresentation | undefined> =>
	storeStream({
		subscribe,
		read: () => {
			const assignment = latestAssignment
			return assignment && assignment.userId === userId ? assignment.presentation : undefined
		},
	})

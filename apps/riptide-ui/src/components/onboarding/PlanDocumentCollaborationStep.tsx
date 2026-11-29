import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	PlanDocumentCollaborationStep as PlanDocumentCollaborationStepUi,
	PlanDocumentCollaborationStepEvents,
} from './PlanDocumentCollaborationStep.ui'

interface PlanDocumentCollaborationStepProps {
	expanded: boolean
	onCreateRpiTask: () => void
}

export function PlanDocumentCollaborationStep({ expanded, onCreateRpiTask }: PlanDocumentCollaborationStepProps) {
	return (
		<Island
			component={PlanDocumentCollaborationStepUi}
			props={{ expanded }}
			onEmit={(event) =>
				PlanDocumentCollaborationStepEvents.match(event, { RequestedCreateRpiTask: () => onCreateRpiTask() })
			}
		/>
	)
}

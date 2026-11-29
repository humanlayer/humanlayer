import { Island } from '@humanlayer/ui/effect-ui/Island'

import { TaskDetailsEvents, WiredTaskDetails as WiredTaskDetailsUi } from '@/minimalist/components/TaskDetails.ui'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * Where the task runs and who is on it: project, directory, branch, host, workflow, ticket, owner,
 * and everyone else who started a session or left a comment.
 */
export function WiredTaskDetails({ taskId }: { taskId: string }) {
	const { showToast } = useUi()
	return (
		<Island
			component={WiredTaskDetailsUi}
			props={{ taskId }}
			onEmit={(event) => TaskDetailsEvents.match(event, { RequestedToast: ({ text }) => showToast(text) })}
		/>
	)
}

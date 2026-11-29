import { Island } from '@humanlayer/ui/effect-ui/Island'

import { TaskSelector as TaskSelectorUi, TaskSelectorEvents } from './TaskSelector.ui'

export interface TaskOption {
	id: string
	name: string
}

interface TaskSelectorProps {
	value: string | null // task ID
	onChange: (taskId: string | null) => void
	tasks: TaskOption[]
	placeholder: string
	disabled?: boolean
	matchTriggerWidth?: boolean
}

export function TaskSelector({
	value,
	onChange,
	tasks,
	placeholder,
	disabled = false,
	matchTriggerWidth = false,
}: TaskSelectorProps) {
	return (
		<Island
			component={TaskSelectorUi}
			props={{ value, tasks, placeholder, disabled, matchTriggerWidth }}
			onEmit={(event) =>
				TaskSelectorEvents.match(event, {
					RequestedChangeTask: ({ taskId }) => onChange(taskId),
				})
			}
		/>
	)
}

import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { TaskLabelCell as TaskLabelCellUi } from './TaskLabelCell.ui'

export interface TaskLabelCellProps {
	taskId: string
}

/**
 * Renders the most progressed RPI label for a task.
 * Returns empty cell if task has no labeled sessions.
 */
export const TaskLabelCell: FC<TaskLabelCellProps> = ({ taskId }) => (
	<Island component={TaskLabelCellUi} props={{ taskId }} />
)

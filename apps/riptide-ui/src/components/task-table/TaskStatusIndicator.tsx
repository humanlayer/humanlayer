import { Island } from '@humanlayer/ui/effect-ui/Island'
import { memo } from 'react'

import { TaskStatusIndicator as TaskStatusIndicatorUi } from './TaskStatusIndicator.ui'

interface TaskStatusIndicatorProps {
	taskId: string
}

export const TaskStatusIndicator = memo(function TaskStatusIndicator({ taskId }: TaskStatusIndicatorProps) {
	return <Island component={TaskStatusIndicatorUi} props={{ taskId }} />
})

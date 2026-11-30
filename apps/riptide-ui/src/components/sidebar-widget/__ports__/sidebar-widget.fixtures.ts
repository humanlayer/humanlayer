import type { Todo } from '@humanlayer/ui/components/todo-widget'
import type { MinimapEvent } from '@humanlayer/ui/components/vertical-minimap'

export const MOCK_EVENTS: MinimapEvent[] = [
	{ id: '1', eventType: 'message', role: 'user' },
	{ id: '2', eventType: 'message', role: 'assistant' },
	{ id: '3', eventType: 'tool_call', toolName: 'Read', toolId: 'read-1', isCompleted: true },
	{ id: '4', eventType: 'tool_result' },
	{ id: '5', eventType: 'tool_call', toolName: 'Edit', toolId: 'edit-1', isCompleted: true },
	{ id: '6', eventType: 'tool_result' },
	{ id: '7', eventType: 'message', role: 'assistant' },
	{
		id: '8',
		eventType: 'tool_call',
		toolName: 'Bash',
		toolId: 'bash-1',
		approvalStatus: 'pending',
		isCompleted: false,
	},
]

export const MOCK_TODOS: Todo[] = [
	{ id: '1', content: 'Research existing implementation', status: 'completed' },
	{ id: '2', content: 'Extract EventIcon component', status: 'completed' },
	{ id: '3', content: 'Create TodoWidget pure component', status: 'in_progress' },
	{ id: '4', content: 'Extract VerticalMinimap', status: 'pending' },
	{ id: '5', content: 'Create SidebarWidget wrapper', status: 'pending' },
]

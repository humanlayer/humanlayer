import { List, SquareKanban } from 'lucide-react'
import { useCallback } from 'react'

import { useTaskViewPreferencesStore } from '@/hooks/stores/taskViewPreferencesStore'
import { useCommandPaletteAction } from '@/hooks/useCommandPaletteAction'

import { ReactWiredListTasksView } from './ReactWiredListTasksView.reference'

// The React TasksTab before its port, kept to compare against. It always draws the List layout here: the story stages `layout: 'list'`.
export function ReactTasksTab() {
	const layout = useTaskViewPreferencesStore((s) => s.layout)
	const setLayout = useTaskViewPreferencesStore((s) => s.setLayout)

	const isList = layout === 'list'
	const switchLayout = useCallback(() => setLayout(isList ? 'board' : 'list'), [setLayout, isList])
	useCommandPaletteAction({
		id: 'tasks-switch-layout',
		label: isList ? 'Tasks: Board view' : 'Tasks: List view',
		icon: isList ? SquareKanban : List,
		onSelect: switchLayout,
	})

	return <ReactWiredListTasksView />
}

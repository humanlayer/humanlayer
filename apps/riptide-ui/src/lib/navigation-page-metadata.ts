export type NavigationPageIcon = 'tasks' | 'session' | 'draft' | 'settings' | 'archive' | 'context-shards' | 'page'

export type NavigationPageMetadata = {
	label: string
	icon: NavigationPageIcon
}

export const NAVIGATION_PAGE_METADATA = {
	tasks: { label: 'Tasks', icon: 'tasks' },
	sessions: { label: 'Sessions', icon: 'session' },
	drafts: { label: 'Drafts', icon: 'draft' },
	contextShards: { label: 'Context Shards', icon: 'context-shards' },
	newTask: { label: 'New Task', icon: 'draft' },
	newSession: { label: 'New Session', icon: 'draft' },
	settings: { label: 'Settings', icon: 'settings' },
	archivedTasks: { label: 'Archived Tasks', icon: 'archive' },
	archivedSessions: { label: 'Archived Sessions', icon: 'archive' },
	page: { label: 'Riptide', icon: 'page' },
} as const

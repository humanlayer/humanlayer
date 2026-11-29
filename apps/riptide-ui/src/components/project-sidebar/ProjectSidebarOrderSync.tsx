import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useId } from 'react'

import type { ProjectSidebarStore } from '@/hooks/stores/projectSidebarStore'

import {
	ProjectSidebarArchiveSync as ProjectSidebarArchiveSyncUi,
	ProjectSidebarOrderSnapshot as ProjectSidebarOrderSnapshotUi,
} from './ProjectSidebarOrderSync.ui'

/** One keyed mount observes one authoritative snapshot, never infers deletion from missing rows. */
export function ProjectSidebarOrderSnapshot({
	store,
	groups,
}: {
	store: ProjectSidebarStore
	groups: { id: string; taskIds: string[] }[]
}) {
	const islandKey = useId()
	return <Island component={ProjectSidebarOrderSnapshotUi} props={{ store, groups }} islandKey={islandKey} />
}

export function ProjectSidebarArchiveSync({ store }: { store: ProjectSidebarStore }) {
	const islandKey = useId()
	return <Island component={ProjectSidebarArchiveSyncUi} props={{ store }} islandKey={islandKey} />
}

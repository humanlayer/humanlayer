import type { SidebarItem } from '@humanlayer/ui/components/sidebar/types'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useId } from 'react'

import { ProjectSidebarFocusSync as ProjectSidebarFocusSyncUi } from './ProjectSidebarFocusSync.ui'

/** Keyed by the rendered IDs: handles route-seeded idle sessions, caps, archives and collapsed groups. */
export function ProjectSidebarFocusSync({ items }: { items: SidebarItem[] }) {
	const islandKey = useId()
	return <Island component={ProjectSidebarFocusSyncUi} props={{ items }} islandKey={islandKey} />
}

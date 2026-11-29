import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Predicate } from 'effect'
import type { FC } from 'react'

import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import type { SessionArtifact } from '@/utils/sidebar-transforms'

import { WiredArtifactsList as WiredArtifactsListUi } from './WiredArtifactsList.ui'

export interface WiredArtifactsListProps {
	artifacts: SessionArtifact[]
	onArtifactClick: (artifactId: string) => void
	className?: string
	taskId: string
	/** Always supplied by the live caller; `undefined` when the viewer's identity is not yet known. */
	currentUserId: string | undefined
	deletedArtifacts: TaskArtifact[]
	/** Always supplied by the live caller; `undefined` when no trash affordance is wired. */
	onDeletedArtifactClick: ((artifactId: string) => void) | undefined
	/**
	 * When true, artifacts are segmented by read/write/edit category headers.
	 * When false, artifacts are shown as a flat list without category headers.
	 */
	segmentByReadWriteEdit: boolean
	/** When true, the current user can delete any artifact in this list (e.g. task edit access). */
	canDeleteAnyArtifact: boolean | undefined
}

export const WiredArtifactsList: FC<WiredArtifactsListProps> = ({
	artifacts,
	onArtifactClick,
	className,
	taskId,
	currentUserId,
	deletedArtifacts,
	onDeletedArtifactClick,
	segmentByReadWriteEdit,
	canDeleteAnyArtifact,
}) => (
	<Island
		component={WiredArtifactsListUi}
		props={{
			artifacts,
			className,
			taskId,
			currentUserId,
			deletedArtifacts,
			segmentByReadWriteEdit,
			canDeleteAnyArtifact,
		}}
		onEmit={(event) => {
			if (Predicate.isTagged(event, 'RequestedOpenArtifact')) {
				onArtifactClick(event.artifactId)
				return
			}
			if (Predicate.isTagged(event, 'RequestedOpenDeletedArtifact')) {
				onDeletedArtifactClick?.(event.artifactId)
			}
		}}
	/>
)

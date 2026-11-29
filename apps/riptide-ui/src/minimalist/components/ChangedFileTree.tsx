import type { TaskDiffFileRowType } from '@humanlayer/streams/diff'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ChangedFileTree as ChangedFileTreeUi } from '@/minimalist/components/ChangedFileTree.ui'

/**
 * The changed files as a folder tree. Picking a file selects its diff. Rebuilt when the files,
 * their marks or the selection change, which also resets folders you closed.
 */
export function ChangedFileTree({
	files,
	selectedId,
	isViewed,
	commentCount,
	onSelect,
}: {
	files: readonly TaskDiffFileRowType[]
	selectedId: string | undefined
	isViewed: (file: TaskDiffFileRowType) => boolean
	commentCount: (file: TaskDiffFileRowType) => number
	onSelect: (fileId: string) => void
}) {
	return (
		<Island
			component={ChangedFileTreeUi}
			props={{ files, selectedId, isViewed, commentCount }}
			onEmit={(event) => onSelect(event.fileId)}
		/>
	)
}

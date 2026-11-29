import type { SelectedLineRange } from '@pierre/diffs'

import { Island } from '../../effect-ui/Island'
import { DiffCommentComposer as DiffCommentComposerUi } from './diff-comment-composer.ui'

export interface DiffCommentComposerSubmission {
	readonly taskId: string
	readonly contentText: string
	readonly contentJson: string
	readonly anchor: {
		readonly v: 1
		readonly repoId: string
		readonly path: string
		readonly patchHash: string
		readonly sourceVersionId?: string
		readonly selectedDiff?: string
		readonly start: { readonly side: 'old' | 'new'; readonly line: number }
		readonly end: { readonly side: 'old' | 'new'; readonly line: number }
	}
}

export interface DiffCommentComposerProps {
	readonly taskId: string
	readonly repoId: string
	readonly path: string
	readonly patchHash: string
	/** Left-side version of the comparison on screen; omit when it is the file at task start. */
	readonly sourceVersionId?: string
	/** The selected rows of the comparison on screen, as built by `buildDiffCommentSelectedDiff`. */
	readonly selectedDiff?: string
	readonly range: SelectedLineRange
	readonly onSubmit: (submission: DiffCommentComposerSubmission) => Promise<boolean>
	readonly onDismiss: () => void
}

export function DiffCommentComposer({
	taskId,
	repoId,
	path,
	patchHash,
	sourceVersionId,
	selectedDiff,
	range,
	onSubmit,
	onDismiss,
}: DiffCommentComposerProps) {
	return (
		<Island
			component={DiffCommentComposerUi}
			props={{ taskId, repoId, path, patchHash, sourceVersionId, selectedDiff, range, onSubmit }}
			onEmit={() => onDismiss()}
		/>
	)
}

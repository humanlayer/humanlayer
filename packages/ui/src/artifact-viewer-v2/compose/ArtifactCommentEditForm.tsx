import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'

import { Island } from '../../effect-ui/Island'
import { ArtifactCommentEditForm as ArtifactCommentEditFormUi } from './ArtifactCommentEditForm.ui'

export interface ArtifactCommentEditFormProps {
	commentId: string
	initialText: string
	contentJson: ArtifactComment['content_json']
	editing: boolean
	pending: boolean
	error: string | null
	onStartEditing: () => void
	onCancel: () => void
	onSubmit: (input: {
		commentId: string
		contentText: string
		contentJson: ArtifactComment['content_json']
	}) => Promise<boolean>
}

export interface ArtifactCommentEditDraftMarkProps {
	onEdit: () => void
}

export function ArtifactCommentEditDraftMark({ onEdit }: ArtifactCommentEditDraftMarkProps) {
	return (
		<button type="button" className="artifact-viewer-v2-comment-edit-draft" onClick={onEdit}>
			edit in progress
		</button>
	)
}

export function ArtifactCommentEditForm({
	commentId,
	initialText,
	contentJson,
	editing,
	pending,
	error,
	onStartEditing,
	onCancel,
	onSubmit,
}: ArtifactCommentEditFormProps) {
	return (
		<Island
			component={ArtifactCommentEditFormUi}
			props={{ commentId, initialText, contentJson, editing, pending, error, onSubmit }}
			onEmit={(event) => {
				if (event._tag === 'RequestedStartEditing') {
					onStartEditing()
				} else if (event._tag === 'RequestedCancel') {
					onCancel()
				}
			}}
			islandKey={`comment-edit-form:${commentId}`}
		/>
	)
}

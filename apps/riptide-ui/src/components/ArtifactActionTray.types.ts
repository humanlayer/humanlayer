export type ArtifactActionKey = 'view-mode' | 'search' | 'copy' | 'viewer-version' | 'comments' | 'artifact-actions'

export const ARTIFACT_ACTION_OVERFLOW_ORDER: readonly ArtifactActionKey[] = [
	'view-mode',
	'artifact-actions',
	'viewer-version',
	'copy',
	'comments',
	'search',
]

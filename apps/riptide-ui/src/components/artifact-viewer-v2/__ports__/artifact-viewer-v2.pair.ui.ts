import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { userAuthoredCommentColumns } from '@humanlayer/db/artifact-comment-author'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { AnchorV2 } from '@humanlayer/ui/artifact-viewer-v2'
import { Schema } from 'effect'

import { type ArtifactReview, READ_ONLY_PERSISTENCE } from '../ArtifactViewerV2'
import { ArtifactViewerV2 } from '../ArtifactViewerV2.ui'

export const ViewerPairVariant = Schema.Literals(['rendered', 'raw', 'diff', 'reviewed', 'fullscreen'])
export type ViewerPairVariant = typeof ViewerPairVariant.Type

export const VIEWER_PAIR_ARTIFACT = 'viewer-pair-artifact'

export const VIEWER_PAIR_MARKDOWN = [
	'# Plan',
	'',
	'The first paragraph explains the change.',
	'',
	'## Steps',
	'',
	'- Read the brief',
	'- Port the file',
	'',
	'Closing notes with `code`.',
	'',
].join('\n')

const HEADING_ANCHOR: AnchorV2 = {
	v: 2,
	scope: 'block',
	selectedText: 'Plan',
	start: {
		blockType: 'heading',
		blockText: 'Plan',
		previousBlockText: null,
		nextBlockText: 'The first paragraph explains the change.',
		offset: 0,
	},
	end: {
		blockType: 'heading',
		blockText: 'Plan',
		previousBlockText: null,
		nextBlockText: 'The first paragraph explains the change.',
		offset: 4,
	},
}

const row = (overrides: Partial<ArtifactComment>): ArtifactComment => ({
	id: 'c1',
	organization_id: 'org',
	resource_owner_user_id: 'owner',
	task_id: 'task',
	...userAuthoredCommentColumns('user-1'),
	reply_to_comment_id: null,
	created_at: 100n,
	updated_at: 100n,
	content_text: 'Is this the right title?',
	content_json: null,
	artifact_id: VIEWER_PAIR_ARTIFACT,
	created_at_artifact_version_id: null,
	commented_upon_block_text: null,
	previous_block_text: null,
	next_block_text: null,
	anchor_json: HEADING_ANCHOR,
	kind: 'comment',
	is_resolved: false,
	resolved_by_user_id: null,
	is_deleted: false,
	created_by_agent: false,
	...overrides,
})

// A signed-in review with one open thread on the title: the rail has something to show.
export const reviewOf = (variant: ViewerPairVariant): ArtifactReview | null => {
	if (variant !== 'reviewed' && variant !== 'fullscreen') {
		return null
	}
	return {
		rows: [
			row({}),
			row({ id: 'c2', reply_to_comment_id: 'c1', anchor_json: null, content_text: 'Yes.', created_at: 200n }),
		],
		authors: new Map([['user-1', { displayName: 'Dana Reviewer' }]]),
		commentsReady: true,
		persistence: READ_ONLY_PERSISTENCE,
		identity: { userId: 'user-2' },
		currentUserDisplayName: 'Ada Lovelace',
		canModeratePublicComments: false,
		delivery: null,
	}
}

const ViewerMessage = UiSchema.TaggedEnum({ Noted: {} })

// A parent for the viewer: a component that places slots needs one.
export const ArtifactViewerV2Demo = Html.component({
	name: 'ArtifactViewerV2Demo',
	props: Schema.Struct({ variant: ViewerPairVariant }),
	model: Schema.Struct({}),
	message: ViewerMessage,
}).make({
	init: () => ({}),
	update: { Noted: ($) => $.model },
	view: (h) => {
		const { variant } = h.props
		const viewMode = variant === 'raw' || variant === 'diff' ? variant : 'rendered'
		return ArtifactViewerV2(h, {
			props: {
				artifactId: VIEWER_PAIR_ARTIFACT,
				review: reviewOf(variant),
				content: VIEWER_PAIR_MARKDOWN,
				fileName: 'plan.md',
				displayMode: variant === 'fullscreen' ? 'fullscreen' : 'sidebar',
				viewMode,
				showSearchButton: true,
			},
			onEmit: {
				RequestedViewMode: () => ViewerMessage.Noted(),
				RequestedSearchToggle: () => ViewerMessage.Noted(),
				CreatedEditor: () => ViewerMessage.Noted(),
				RegisteredPresentationHandle: () => ViewerMessage.Noted(),
				PickedVersionSource: () => ViewerMessage.Noted(),
				PickedVersionDestination: () => ViewerMessage.Noted(),
				RequestedVersionRetry: () => ViewerMessage.Noted(),
			},
			slots: { actionsMenu: undefined, search: undefined },
		})
	},
})

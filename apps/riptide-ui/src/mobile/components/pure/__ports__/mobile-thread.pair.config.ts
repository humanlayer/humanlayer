import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'

import type { MobileCommentUserInfo } from '../MobileCommentThread'

export const THINKING_EVENT: ConversationEvent = {
	id: 'thinking-1',
	sessionId: 'session-1',
	eventType: 'thinking',
	role: 'assistant',
	createdAt: new Date(0),
	content: `There are two timestamp code paths in the mobile tree: MobileMessageRow renders the absolute time and MobileSessionRow renders the relative "5m ago" label.

If I only patch one, they'll keep drifting. Let me pull the formatting into one shared helper so both read from a single source of truth, then update each call site.`,
}

export type ThinkingCaseName = 'collapsed' | 'expanded' | 'streaming'

export const thinkingCase = (name: ThinkingCaseName) => {
	switch (name) {
		case 'collapsed':
			return { durationSeconds: 7, isStreaming: false, isExpanded: false }
		case 'expanded':
			return { durationSeconds: 7, isStreaming: false, isExpanded: true }
		case 'streaming':
			return { durationSeconds: null, isStreaming: true, isExpanded: false }
	}
}

// Days ago, so the relative label stays "3d ago" for the length of a run.
const DAYS_AGO = (days: number) => BigInt(Date.now() - days * 86_400_000)

export const USER_LOOKUP = new Map<string, MobileCommentUserInfo>([
	['user_anna', { displayName: 'Anna Chen' }],
	['user_bob', { displayName: 'Bob Park' }],
])

const makeComment = (overrides: Partial<ArtifactComment>): ArtifactComment => ({
	id: 'comment-root',
	organization_id: 'org_mock',
	resource_owner_user_id: 'user_anna',
	task_id: 'task_mock',
	created_by_user_id: 'user_anna',
	reply_to_comment_id: null,
	created_at: DAYS_AGO(3),
	updated_at: DAYS_AGO(3),
	content_text: 'This should probably handle the empty-list case.',
	content_json: null,
	anchor_json: null,
	artifact_id: 'artifact_mock',
	created_at_artifact_version_id: null,
	commented_upon_block_text: null,
	previous_block_text: null,
	next_block_text: null,
	kind: 'comment',
	is_resolved: false,
	resolved_by_user_id: null,
	is_deleted: false,
	created_by_agent: false,
	anonymous_author_id: null,
	anonymous_guest_name: null,
	created_via_public_share: false,
	...overrides,
})

export const ROOT_COMMENT = makeComment({ content_text: 'Should we wrap this in a try/catch? fetchData can reject.' })

export const REPLIES = [
	makeComment({
		id: 'comment-reply-1',
		reply_to_comment_id: 'comment-root',
		created_by_user_id: 'user_bob',
		created_at: DAYS_AGO(2),
		content_text: 'Good call, adding it now.',
	}),
	makeComment({
		id: 'comment-reply-2',
		reply_to_comment_id: 'comment-root',
		created_by_user_id: 'user_bob',
		created_by_agent: true,
		created_at: DAYS_AGO(1),
		content_text: 'Done in the latest revision.',
	}),
]

export type ThreadCaseName = 'own' | 'other' | 'anchored' | 'outdated'

export interface ThreadCase {
	currentUserId: string
	showAnchorContext?: boolean
	canJumpToBlock?: boolean
	anchorText?: string
	anchorStatus?: 'resolved' | 'outdated'
	isUnread?: boolean
	resolved?: boolean
	actionLabels?: string[]
}

export const threadCase = (name: ThreadCaseName): ThreadCase => {
	switch (name) {
		case 'own':
			return { currentUserId: 'user_anna' }
		case 'other':
			return { currentUserId: 'user_bob', isUnread: true }
		case 'anchored':
			return {
				currentUserId: 'user_bob',
				showAnchorContext: true,
				canJumpToBlock: true,
				anchorText: 'const result = await fetchData()\nreturn result.items',
				resolved: true,
				actionLabels: ['Resolve', 'Copy'],
			}
		case 'outdated':
			return {
				currentUserId: 'user_anna',
				showAnchorContext: true,
				anchorStatus: 'outdated',
				anchorText: 'const result = await fetchData()',
				actionLabels: ['Send to agent'],
			}
	}
}

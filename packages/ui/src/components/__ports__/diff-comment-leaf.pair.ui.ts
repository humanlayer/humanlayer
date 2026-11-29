import type { ProjectableDiffComment } from '../../lib/diff-review/project-diff-comments'

const AT = BigInt(Date.UTC(2026, 0, 15, 10, 30))

const base = {
  id: 'comment-1',
  organization_id: 'org-1',
  resource_owner_user_id: 'user-owner',
  task_id: 'task-1',
  created_by_user_id: 'user-ada',
  reply_to_comment_id: null,
  created_at: AT,
  updated_at: AT,
  content_text: 'This **branch** should return early when the diff is empty.',
  content_json: null,
  anchor_json: null,
  is_resolved: false,
  resolved_by_user_id: null,
  is_deleted: false,
  created_by_agent: false,
  author: { firstName: 'Ada', lastName: 'Lovelace', email: 'ada@example.com' },
} satisfies ProjectableDiffComment

export const DIFF_COMMENT_LEAF_FIXTURES = {
  other: base,
  own: { ...base, id: 'comment-2', created_by_user_id: 'user-me' },
  agent: { ...base, id: 'comment-3', created_by_agent: true, content_text: 'Ada asked the agent to look at this.' },
  deleted: { ...base, id: 'comment-4', is_deleted: true },
} satisfies Record<string, ProjectableDiffComment>

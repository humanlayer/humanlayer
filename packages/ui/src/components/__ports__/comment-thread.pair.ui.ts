import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { draftSessionStorageKeys } from '../../lib/draft-session-storage-keys'
import { createMockComment } from '../__stories__/comment-fixtures'
import { CommentThread } from '../comment-thread.ui'

export const COMMENT_THREAD_PAIR_USER = 'user_pair_1'

const HOUR = 60 * 60 * 1000

export const COMMENT_THREAD_PAIR_USERS = new Map([
  ['user_pair_1', { displayName: 'Anna Chen', avatarUrl: undefined }],
  ['user_pair_2', { displayName: 'Bob Park', avatarUrl: undefined }],
])

const comment = (id: string, hoursAgo: number, overrides: Partial<ArtifactComment>) =>
  createMockComment({
    id,
    created_by_user_id: COMMENT_THREAD_PAIR_USER,
    created_at: BigInt(Date.now() - hoursAgo * HOUR),
    updated_at: BigInt(Date.now() - hoursAgo * HOUR),
    ...overrides,
  })

export const CommentThreadPairScenarioName = Schema.Literals([
  'single',
  'replies',
  'many',
  'resolved',
  'outdated',
  'actions',
  'draft',
])
export type CommentThreadPairScenarioName = Schema.Schema.Type<typeof CommentThreadPairScenarioName>

export interface CommentThreadPairScenario {
  readonly root: ArtifactComment
  readonly replies: ArtifactComment[]
  readonly canResolve?: boolean
  readonly canUnresolve?: boolean
  readonly canEdit?: boolean
  readonly canCollapse?: boolean
  readonly canAppendToAgentInput?: boolean
  readonly isOutdated?: boolean
  // A reply draft saved before the thread shows.
  readonly savedReplyDraft?: string
}

const replyTo = (rootId: string, index: number, text: string) =>
  comment(`pair-thread-${rootId}-reply-${index}`, 2, {
    reply_to_comment_id: rootId,
    created_by_user_id: index % 2 === 0 ? 'user_pair_2' : COMMENT_THREAD_PAIR_USER,
    content_text: text,
  })

export const scenarioOf = (name: CommentThreadPairScenarioName): CommentThreadPairScenario => {
  switch (name) {
    case 'single': {
      const root = comment('pair-thread-single', 3, { content_text: 'This needs to be updated, see `fetchData`.' })
      return { root, replies: [], canEdit: true }
    }
    case 'replies': {
      const root = comment('pair-thread-replies', 3, { content_text: 'Should this be a constant?' })
      return {
        root,
        replies: [replyTo(root.id, 0, 'Agreed, fixing now.'), replyTo(root.id, 1, 'Thanks, I will take another look.')],
        canEdit: true,
      }
    }
    case 'many': {
      const root = comment('pair-thread-many', 5, { content_text: 'A long thread about naming.' })
      return {
        root,
        replies: Array.from({ length: 8 }, (_, index) => replyTo(root.id, index, `Reply number ${index + 1}.`)),
      }
    }
    case 'resolved': {
      const root = comment('pair-thread-resolved', 4, { is_resolved: true, content_text: 'Done in the last commit.' })
      return { root, replies: [replyTo(root.id, 0, 'Confirmed.')], canResolve: true, canUnresolve: true }
    }
    case 'outdated': {
      const root = comment('pair-thread-outdated', 6, {
        created_by_user_id: 'user_pair_2',
        content_text: 'The block this pointed at is gone.',
      })
      return { root, replies: [], isOutdated: true }
    }
    case 'actions': {
      const root = comment('pair-thread-actions', 3, { content_text: 'Please review this section.' })
      return {
        root,
        replies: [replyTo(root.id, 0, 'On it.')],
        canEdit: true,
        canResolve: true,
        canUnresolve: true,
        canCollapse: true,
        canAppendToAgentInput: true,
      }
    }
    case 'draft': {
      const root = comment('pair-thread-draft', 3, { content_text: 'Open question about the API.' })
      return { root, replies: [], savedReplyDraft: 'half-written reply' }
    }
  }
}

// Writes the saved draft the scenario starts with, as `useSessionStorage` does (JSON under the key).
export const seedScenario = (name: CommentThreadPairScenarioName) => {
  const { root, savedReplyDraft } = scenarioOf(name)
  const key = draftSessionStorageKeys.reply(root.id)
  if (savedReplyDraft === undefined) {
    window.sessionStorage.removeItem(key)
    return
  }
  window.sessionStorage.setItem(key, JSON.stringify(savedReplyDraft))
}

export const CommentThreadPairDemo = Html.component({
  name: 'CommentThreadPairDemo',
  props: Schema.Struct({ scenario: CommentThreadPairScenarioName }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const scenario = scenarioOf(h.props.scenario)
    return h.div.class('w-80').children(
      CommentThread(h, {
        props: {
          rootComment: scenario.root,
          replies: scenario.replies,
          onReply: () => undefined,
          canEdit: scenario.canEdit,
          canResolve: scenario.canResolve,
          canUnresolve: scenario.canUnresolve,
          canCollapse: scenario.canCollapse,
          canAppendToAgentInput: scenario.canAppendToAgentInput,
          currentUserId: COMMENT_THREAD_PAIR_USER,
          userLookup: COMMENT_THREAD_PAIR_USERS,
          isOutdated: scenario.isOutdated,
        },
        onEmit: {
          Deleted: () => undefined,
          Edited: () => undefined,
          Resolved: () => undefined,
          Unresolved: () => undefined,
          Collapsed: () => undefined,
          RequestedAppendToAgentInput: () => undefined,
        },
      }),
    )
  },
})

import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { draftSessionStorageKeys } from '../../lib/draft-session-storage-keys'
import { createMockComment } from '../__stories__/comment-fixtures'
import { CommentCard, CommentEditForm } from '../comment-card.ui'

export const COMMENT_CARD_PAIR_USER = 'user_pair_1'

const THREE_HOURS = 3 * 60 * 60 * 1000

const LONG_TEXT = [
  'This section needs a rewrite.',
  '',
  '- The first point explains the migration plan in more detail than a card can show.',
  '- The second point lists the follow-up work.',
  '- The third point is about naming.',
  '- The fourth point is about tests.',
  '- The fifth point is about documentation.',
  '- The sixth point is about rollout.',
  '- The seventh point is about metrics.',
  '- The eighth point closes the list.',
].join('\n')

const FULL_ACTIONS = {
  canEdit: true,
  canDelete: true,
  canResolve: true,
  canCollapse: true,
  canCopyThreadForLlm: true,
  canAppendToAgentInput: true,
  canSendThreadToAgent: true,
  canSendThreadToAgentAndResolve: true,
}

export interface CommentCardPairScenario {
  readonly comment: ArtifactComment
  readonly authorDisplayName?: string
  readonly isReply?: boolean
  readonly hideHighlightedText?: boolean
  readonly isOutdated?: boolean
  readonly flags: Partial<typeof FULL_ACTIONS> & { readonly canUnresolve?: boolean }
  // An edit draft saved before the card shows, for the "edit in progress" hint.
  readonly savedEditDraft?: string
}

const base = (id: string, overrides: Partial<ArtifactComment>) =>
  createMockComment({
    id,
    created_by_user_id: COMMENT_CARD_PAIR_USER,
    created_at: BigInt(Date.now() - THREE_HOURS),
    ...overrides,
  })

export const CommentCardPairScenarioName = Schema.Literals(['own', 'reply', 'agent', 'resolved', 'long', 'draft'])
export type CommentCardPairScenarioName = Schema.Schema.Type<typeof CommentCardPairScenarioName>

export const scenarioOf = (name: CommentCardPairScenarioName): CommentCardPairScenario => {
  switch (name) {
    case 'own':
      return {
        comment: base('pair-own', {
          content_text: 'This needs to be updated, see `fetchData`.',
          commented_upon_block_text: 'const result = await fetchData()',
        }),
        authorDisplayName: 'Anna Chen',
        flags: FULL_ACTIONS,
      }
    case 'reply':
      return {
        comment: base('pair-reply', { created_by_user_id: 'user_other', content_text: 'Agreed, fixing now.' }),
        authorDisplayName: 'Bob Park',
        isReply: true,
        flags: { canEdit: true, canDelete: true },
      }
    case 'agent':
      return {
        comment: base('pair-agent', {
          created_by_user_id: 'user_other',
          created_by_agent: true,
          content_text: 'The agent flagged this block.',
        }),
        authorDisplayName: 'Carol Wu',
        isOutdated: true,
        flags: { canResolve: true },
      }
    case 'resolved':
      return {
        comment: base('pair-resolved', { is_resolved: true, content_text: 'Done in the last commit.' }),
        authorDisplayName: 'Anna Chen',
        flags: { canResolve: true, canUnresolve: true, canDelete: true },
      }
    case 'long':
      return {
        comment: base('pair-long', { content_text: LONG_TEXT }),
        authorDisplayName: 'Anna Chen',
        flags: { canResolve: true },
      }
    case 'draft':
      return {
        comment: base('pair-draft', { content_text: 'Original comment text.' }),
        authorDisplayName: 'Anna Chen',
        flags: { canEdit: true },
        savedEditDraft: 'half-written edit',
      }
  }
}

// Writes the saved draft the scenario starts with, as `useSessionStorage` does (JSON under the key).
export const seedScenario = (name: CommentCardPairScenarioName) => {
  const { comment, savedEditDraft } = scenarioOf(name)
  const key = draftSessionStorageKeys.edit(comment.id)
  if (savedEditDraft === undefined) {
    window.sessionStorage.removeItem(key)
    return
  }
  window.sessionStorage.setItem(key, JSON.stringify(savedEditDraft))
}

export const CommentCardPairDemo = Html.component({
  name: 'CommentCardPairDemo',
  props: Schema.Struct({ scenario: CommentCardPairScenarioName }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const scenario = scenarioOf(h.props.scenario)
    return h.div.class('w-80 rounded-md border bg-card').children(
      CommentCard(h, {
        props: {
          comment: scenario.comment,
          currentUserId: COMMENT_CARD_PAIR_USER,
          authorDisplayName: scenario.authorDisplayName,
          isReply: scenario.isReply,
          hideHighlightedText: scenario.hideHighlightedText,
          isOutdated: scenario.isOutdated,
          ...scenario.flags,
        },
        onEmit: {
          Deleted: () => undefined,
          Edited: () => undefined,
          Resolved: () => undefined,
          Unresolved: () => undefined,
          Collapsed: () => undefined,
          ClickedHighlight: () => undefined,
          RequestedCopyThreadForLlm: () => undefined,
          RequestedAppendToAgentInput: () => undefined,
          RequestedSendThreadToAgent: () => undefined,
          RequestedSendThreadToAgentAndResolve: () => undefined,
        },
      }),
    )
  },
})

export const CommentEditFormPairDemo = Html.component({
  name: 'CommentEditFormPairDemo',
  props: Schema.Struct({ isReply: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('w-80 rounded-md border bg-card p-3').children(
      CommentEditForm(h, {
        props: { commentId: 'pair-edit-form', initialText: 'Original comment text.', isReply: h.props.isReply },
        onEmit: { Cancelled: () => undefined, Submitted: () => undefined },
      }),
    ),
})

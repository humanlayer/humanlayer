import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { AgentPreview } from '../conversation-stream/agent-preview.ui'
import type { ConversationEvent } from '../conversation-stream/types'

const base = { id: 'e', sessionId: 's', eventType: 'tool_call', createdAt: new Date(0) } as const

// SAFETY: the fixtures set only fields ConversationEvent declares; eventType is one of its members.
const event = (fields: Partial<ConversationEvent>) => ({ ...base, ...fields }) as ConversationEvent

export const AgentPreviewCases = {
  Bash: { latestEvent: event({ toolName: 'Bash', toolInputJson: '{"command":"bun run typecheck --filter @humanlayer/ui"}' }), toolCallCount: 1 },
  Read: { latestEvent: event({ toolName: 'Read', toolInputJson: '{"file_path":"packages/ui/src/index.ts"}' }), toolCallCount: 3 },
  Write: { latestEvent: event({ toolName: 'write', toolInputJson: '{}' }), toolCallCount: 2 },
  Grep: { latestEvent: event({ toolName: 'Grep', toolInputJson: '{"pattern":"useState"}' }), toolCallCount: 1 },
  Task: { latestEvent: event({ toolName: 'Task', toolInputJson: '{"subagent_type":"researcher","description":"Find usages"}' }), toolCallCount: 1 },
  Unknown: { latestEvent: event({ toolName: 'Custom_Tool', toolInputJson: 'not json' }), toolCallCount: 1 },
  Assistant: { latestEvent: event({ eventType: 'message', role: 'assistant', content: 'I will start by reading the file.' }), toolCallCount: 1 },
  User: { latestEvent: event({ eventType: 'message', role: 'user', content: 'Please fix the bug' }), toolCallCount: 1 },
  Empty: { latestEvent: event({ eventType: 'message', role: 'assistant' }), toolCallCount: 1 },
} as const

export const AgentPreviewPair = Html.component({
  name: 'AgentPreviewPair',
  props: Schema.Struct({ latestEvent: opaque<ConversationEvent>(), toolCallCount: Schema.Number }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => AgentPreview(h, { latestEvent: h.props.latestEvent, toolCallCount: h.props.toolCallCount }),
})

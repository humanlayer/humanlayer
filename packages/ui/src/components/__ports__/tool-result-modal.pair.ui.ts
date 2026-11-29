import { UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ToolResultModal } from '../conversation-stream/tool-result-modal.ui'
import type { ConversationEvent } from '../conversation-stream/types'

export const ToolResultModalCases = ['Bash', 'BashAnsi', 'Edit', 'MultiEdit', 'Subagent', 'Mcp', 'InProgress'] as const
export type ToolResultModalCase = (typeof ToolResultModalCases)[number]

const base = { sessionId: 's1', eventType: 'tool_call', createdAt: new Date(0) } as const

const call = (id: string, toolName: string, input: object, isCompleted = true): ConversationEvent => ({
  ...base,
  id,
  toolName,
  toolInputJson: JSON.stringify(input),
  isCompleted,
})

const result = (id: string, content: string): ConversationEvent => ({
  ...base,
  id,
  eventType: 'tool_result',
  toolResultContent: content,
})

export const modalEvents = (id: ToolResultModalCase) => {
  switch (id) {
    case 'Bash':
      return {
        toolCall: call('c', 'Bash', { command: 'bun test', description: 'Run the tests' }),
        toolResult: result('r', '2 failed\nexit code: 1'),
      }
    case 'BashAnsi':
      return {
        toolCall: call('c', 'bash', { command: 'ls' }),
        toolResult: result('r', 'plain \u001b[31mred\u001b[0m \u001b[32mgreen\u001b[0m'),
      }
    case 'Edit':
      return {
        toolCall: call('c', 'Edit', { file_path: '/repo/src/a.ts', old_string: 'const a = 1\n', new_string: 'const a = 2\n' }),
        toolResult: result('r', 'ok'),
      }
    case 'MultiEdit':
      return {
        toolCall: call('c', 'MultiEdit', {
          file_path: '/repo/src/a.ts',
          edits: [
            { old_string: 'a\n', new_string: 'b\n' },
            { old_string: 'c\n', new_string: 'd\n' },
          ],
        }),
        toolResult: null,
      }
    case 'Subagent':
      return {
        toolCall: call('c', 'Task', { subagent_type: 'researcher', description: 'Look around', prompt: 'Find it', model: 'x' }),
        toolResult: result('r', 'found'),
      }
    case 'Mcp':
      return {
        toolCall: call('c', 'mcp__linear__get_issue', { id: 'ENG-1' }),
        toolResult: result('r', '[{"type":"text","text":"Issue body"}]'),
      }
    case 'InProgress':
      return { toolCall: call('c', 'Read', { file_path: '/repo/src/a.ts' }, false), toolResult: null }
  }
}

const Message = UiSchema.TaggedEnum({ ClosedModal: {}, OpenedFile: { path: Schema.String } })

export const ToolResultModalPairDemo = Html.component({
  name: 'ToolResultModalPairDemo',
  props: Schema.Struct({ id: Schema.Literals(ToolResultModalCases) }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ open: true }),
  update: { ClosedModal: ($) => $.evolve({ open: false }), OpenedFile: ($) => $.model },
  view: (h, model) => {
    const events = modalEvents(h.props.id)
    return ToolResultModal(h, {
      toolCall: model.open ? events.toolCall : null,
      toolResult: model.open ? events.toolResult : null,
      workingDir: '/repo',
      onClose: () => Message.ClosedModal(),
      onOpenFile: (path) => Message.OpenedFile({ path }),
      footer: [h.span.children('Esc to close')],
    }) ?? View.text('')
  },
})

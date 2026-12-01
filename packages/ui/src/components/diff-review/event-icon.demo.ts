import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { EventIcon } from '../event-icon.ui'
import { FileMentionNode } from '../file-mention-node.ui'

const Demo = <Name extends string>(name: Name) =>
  Html.component({ name, props: Schema.Struct({}), model: Schema.Struct({}), message: Schema.Never })

export const EventIconDemo = Demo('EventIconDemo').make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class('flex flex-wrap items-center gap-4 p-4')
      .children(
        EventIcon(h, { eventType: 'message', role: 'user' }),
        EventIcon(h, { eventType: 'message', role: 'assistant' }),
        EventIcon(h, { eventType: 'message', role: 'assistant', isThinking: true, size: 'sm' }),
        EventIcon(h, { eventType: 'message', role: 'system', size: 'md' }),
        EventIcon(h, { eventType: 'system' }),
        EventIcon(h, { eventType: 'tool_result' }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'Bash', isCompleted: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'Bash' }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'Edit', isCompleted: true, size: 'sm' }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'MultiEdit', isCompleted: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'Read', isCompleted: true, size: 'md' }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'LS', isCompleted: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'Glob', isCompleted: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'TodoWrite', isCompleted: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'web_search', isCompleted: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'ExitPlanMode', isCompleted: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'Skill', isCompleted: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'mcp__x__y', isCompleted: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'Task', isCompleted: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'Task', isCompleted: true, isNamedSubagent: true }),
        EventIcon(h, { eventType: 'tool_call', toolName: 'Unknown', isCompleted: true, class: 'text-red-500' }),
      ),
})

export const FileMentionDemo = Demo('FileMentionDemo').make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class('p-4 text-sm')
      .children(
        h.p.children(
          'Inline: ',
          FileMentionNode(h, { id: 'a', label: 'src/index.ts', isDirectory: false, isArtifact: false }).key('f'),
          ' ',
          FileMentionNode(h, { id: 'b', label: 'src/components/', isDirectory: true, isArtifact: false }).key('d'),
          ' ',
          FileMentionNode(h, { id: 'c', label: 'research.md', isDirectory: false, isArtifact: true }).key('a'),
          ' ',
          FileMentionNode(h, { id: 'only/id.ts', label: '', isDirectory: false, isArtifact: false }).key('e'),
        ),
      ),
})

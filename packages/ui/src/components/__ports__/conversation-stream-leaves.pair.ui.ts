import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { EventIcon } from '../conversation-stream/event-icon.ui'
import { UnknownMessageContent } from '../conversation-stream/message-content/unknown-message-content.ui'
import { BashOutputToolCallContent } from '../conversation-stream/tool-content/bash-output-tool-call-content.ui'
import { RpiSkillToolCallContent } from '../conversation-stream/tool-content/rpi-skill-tool-call-content.ui'
import { UnknownToolCallContent } from '../conversation-stream/tool-content/unknown-tool-call-content.ui'

const bashResult = (exitCode: number, stdout: string, stderr: string) =>
  `<status>completed</status><exit_code>${exitCode}</exit_code><stdout>${stdout}</stdout><stderr>${stderr}</stderr>`

const Demo = <Name extends string>(name: Name) =>
  Html.component({ name, props: Schema.Struct({}), model: Schema.Struct({}), message: Schema.Never })

export const EventIconsDemo = Demo('EventIconsDemo').make({ init: () => ({}), update: {}, view: (h) =>
  h.div.class('flex flex-wrap items-center gap-4 p-4').children(
    EventIcon(h, { type: 'message', role: 'user' }),
    EventIcon(h, { type: 'message', role: 'assistant' }),
    EventIcon(h, { type: 'message', role: 'assistant', isThinking: true }),
    EventIcon(h, { type: 'thinking' }),
    EventIcon(h, { type: 'system' }),
    EventIcon(h, { type: 'tool_call', toolName: 'Bash', size: 'sm' }),
    EventIcon(h, { type: 'tool_call', toolName: 'skill', size: 'lg', skillColor: '#e11d48' }),
    EventIcon(h, { type: 'tool_call', toolName: 'Edit', isCompleted: false }),
    EventIcon(h, { type: 'tool_call', toolName: 'web_search' }),
    EventIcon(h, { type: 'tool_call', toolName: 'Task', isNamedSubagent: true }),
    EventIcon(h, { type: 'tool_call', toolName: 'Agent' }),
    EventIcon(h, { type: 'tool_call', toolName: 'mcp__x__y' }),
    EventIcon(h, { type: 'tool_call', toolName: 'TodoWrite' }),
    EventIcon(h, { type: 'tool_call', toolName: 'ExitPlanMode' }),
    EventIcon(h, { type: 'tool_call', toolName: 'Grep' }),
    EventIcon(h, { type: 'tool_call', toolName: 'LS' }),
    EventIcon(h, { type: 'tool_call', toolName: 'Read' }),
  ) })

export const ContentDemo = Demo('ContentDemo').make({ init: () => ({}), update: {}, view: (h) =>
  h.div.class('flex w-[480px] flex-col gap-3 p-4').children(
    UnknownMessageContent(h),
    RpiSkillToolCallContent(h, { skillInput: { skill: 'rpi:plan', args: 'ENG-1234' }, color: '#2563eb' }),
    RpiSkillToolCallContent(h, { skillInput: { skill: 'rpi:research' }, color: '#16a34a' }),
    UnknownToolCallContent(h, {
      toolName: 'mcp__server__do_thing',
      toolInput: { a: 'x'.repeat(80), b: 2, c: 3 },
      isCompleted: true,
      toolResultContent: 'result text',
      isFocused: true,
    }),
    UnknownToolCallContent(h, { toolName: 'Thing', isGroupItem: true, isFocused: true, isCompleted: true, toolResultContent: 'r' }),
    BashOutputToolCallContent(h, {
      toolInput: { bash_id: 'bash_1' },
      isCompleted: true,
      toolResultContent: bashResult(0, 'hello world', ''),
      isFocused: true,
    }),
    BashOutputToolCallContent(h, {
      toolInput: {},
      isCompleted: true,
      toolResultContent: bashResult(2, '', 'boom '.repeat(30)),
    }),
  ) })

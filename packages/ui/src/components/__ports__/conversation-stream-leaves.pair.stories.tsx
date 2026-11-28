import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { EventIcon } from '../conversation-stream/event-icon'
import { UnknownMessageContent } from '../conversation-stream/message-content/unknown-message-content'
import { BashOutputToolCallContent } from '../conversation-stream/tool-content/bash-output-tool-call-content'
import { RpiSkillToolCallContent } from '../conversation-stream/tool-content/rpi-skill-tool-call-content'
import { UnknownToolCallContent } from '../conversation-stream/tool-content/unknown-tool-call-content'
import { ContentDemo, EventIconsDemo } from './conversation-stream-leaves.pair.ui'

const meta: Meta = { title: 'Ports/ConversationStreamLeaves', parameters: { layout: 'centered' } }
export default meta
type Story = StoryObj

const bashResult = (exitCode: number, stdout: string, stderr: string) =>
  `<status>completed</status><exit_code>${exitCode}</exit_code><stdout>${stdout}</stdout><stderr>${stderr}</stderr>`

export const ReactIcons: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-4 p-4">
      <EventIcon type="message" role="user" />
      <EventIcon type="message" role="assistant" />
      <EventIcon type="message" role="assistant" isThinking />
      <EventIcon type="thinking" />
      <EventIcon type="system" />
      <EventIcon type="tool_call" toolName="Bash" size="sm" />
      <EventIcon type="tool_call" toolName="skill" size="lg" skillColor="#e11d48" />
      <EventIcon type="tool_call" toolName="Edit" isCompleted={false} />
      <EventIcon type="tool_call" toolName="web_search" />
      <EventIcon type="tool_call" toolName="Task" isNamedSubagent />
      <EventIcon type="tool_call" toolName="Agent" />
      <EventIcon type="tool_call" toolName="mcp__x__y" />
      <EventIcon type="tool_call" toolName="TodoWrite" />
      <EventIcon type="tool_call" toolName="ExitPlanMode" />
      <EventIcon type="tool_call" toolName="Grep" />
      <EventIcon type="tool_call" toolName="LS" />
      <EventIcon type="tool_call" toolName="Read" />
    </div>
  ),
}

export const PortIcons: Story = { render: () => <Island component={EventIconsDemo} props={{}} /> }

export const ReactContent: Story = {
  render: () => (
    <div className="flex w-[480px] flex-col gap-3 p-4">
      <UnknownMessageContent />
      <RpiSkillToolCallContent skillInput={{ skill: 'rpi:plan', args: 'ENG-1234' }} color="#2563eb" />
      <RpiSkillToolCallContent skillInput={{ skill: 'rpi:research' }} color="#16a34a" />
      <UnknownToolCallContent
        toolName="mcp__server__do_thing"
        toolInput={{ a: 'x'.repeat(80), b: 2, c: 3 }}
        isCompleted
        toolResultContent="result text"
        isFocused
      />
      <UnknownToolCallContent toolName="Thing" isGroupItem isFocused isCompleted toolResultContent="r" />
      <BashOutputToolCallContent
        toolInput={{ bash_id: 'bash_1' }}
        isCompleted
        toolResultContent={bashResult(0, 'hello world', '')}
        isFocused
      />
      <BashOutputToolCallContent toolInput={{}} isCompleted toolResultContent={bashResult(2, '', 'boom '.repeat(30))} />
    </div>
  ),
}

export const PortContent: Story = { render: () => <Island component={ContentDemo} props={{}} /> }

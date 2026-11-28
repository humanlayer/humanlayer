import type { Meta, StoryObj } from '@storybook/react'
import { FileIcon, FileText, FolderIcon } from 'lucide-react'

import { Island } from '../../effect-ui/Island'
import { EventIcon } from '../event-icon'
import { EventIconDemo, FileMentionDemo } from './event-icon.pair.ui'

const meta: Meta = { title: 'Ports/EventIcon', parameters: { layout: 'centered' } }
export default meta
type Story = StoryObj

export const ReactIcons: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-4 p-4">
      <EventIcon eventType="message" role="user" />
      <EventIcon eventType="message" role="assistant" />
      <EventIcon eventType="message" role="assistant" isThinking size="sm" />
      <EventIcon eventType="message" role="system" size="md" />
      <EventIcon eventType="system" />
      <EventIcon eventType="tool_result" />
      <EventIcon eventType="tool_call" toolName="Bash" isCompleted />
      <EventIcon eventType="tool_call" toolName="Bash" />
      <EventIcon eventType="tool_call" toolName="Edit" isCompleted size="sm" />
      <EventIcon eventType="tool_call" toolName="MultiEdit" isCompleted />
      <EventIcon eventType="tool_call" toolName="Read" isCompleted size="md" />
      <EventIcon eventType="tool_call" toolName="LS" isCompleted />
      <EventIcon eventType="tool_call" toolName="Glob" isCompleted />
      <EventIcon eventType="tool_call" toolName="TodoWrite" isCompleted />
      <EventIcon eventType="tool_call" toolName="web_search" isCompleted />
      <EventIcon eventType="tool_call" toolName="ExitPlanMode" isCompleted />
      <EventIcon eventType="tool_call" toolName="Skill" isCompleted />
      <EventIcon eventType="tool_call" toolName="mcp__x__y" isCompleted />
      <EventIcon eventType="tool_call" toolName="Task" isCompleted />
      <EventIcon eventType="tool_call" toolName="Task" isCompleted isNamedSubagent />
      <EventIcon eventType="tool_call" toolName="Unknown" isCompleted className="text-red-500" />
    </div>
  ),
}

export const PortIcons: Story = { render: () => <Island component={EventIconDemo} props={{}} /> }

// FileMentionNode needs a TipTap NodeView context, so the React side renders its markup by hand.
const Mention = ({
  id,
  label,
  isDirectory,
  isArtifact,
}: {
  id: string
  label: string
  isDirectory: boolean
  isArtifact: boolean
}) => (
  <span
    className="mention"
    contentEditable={false}
    data-node-view-wrapper=""
    style={{ whiteSpace: 'normal' }}
    data-mention={id}
    data-is-artifact={isArtifact ? 'true' : 'false'}
    data-is-directory={isDirectory ? 'true' : 'false'}
  >
    {isArtifact ? (
      <FileText className="inline-block mr-1 h-3.5 w-3.5" />
    ) : isDirectory ? (
      <FolderIcon className="inline-block mr-1 h-3.5 w-3.5" />
    ) : (
      <FileIcon className="inline-block mr-1 h-3.5 w-3.5" />
    )}
    {isArtifact ? `@artifact:${label || id}` : `@file:${label || id}`}
  </span>
)

export const ReactMentions: Story = {
  render: () => (
    <div className="p-4 text-sm">
      <p>
        Inline: <Mention id="a" label="src/index.ts" isDirectory={false} isArtifact={false} />{' '}
        <Mention id="b" label="src/components/" isDirectory isArtifact={false} />{' '}
        <Mention id="c" label="research.md" isDirectory={false} isArtifact />{' '}
        <Mention id="only/id.ts" label="" isDirectory={false} isArtifact={false} />
      </p>
    </div>
  ),
}

export const PortMentions: Story = { render: () => <Island component={FileMentionDemo} props={{}} /> }

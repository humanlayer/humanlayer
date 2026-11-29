import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { ApprovalWrapper } from '../conversation-stream/approval-wrapper'
import { ContextCompactionRow } from '../conversation-stream/context-compaction-row'
import { AssistantMessageContent } from '../conversation-stream/message-content/assistant-message-content'
import { UserMessageContent } from '../conversation-stream/message-content/user-message-content'
import { ExitPlanModeToolCallContent } from '../conversation-stream/tool-content/exit-plan-mode-tool-call-content'
import {
  ApprovalWrapperDemo,
  CompactionRowDemo,
  ExitPlanDemo,
  MessageContentDemo,
} from './conversation-stream-content.pair.ui'

const meta: Meta = {
  title: 'Ports/ConversationStreamContent',
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div className="w-[560px] p-4">
        <Story />
      </div>
    ),
  ],
}
export default meta
type Story = StoryObj

const reply = 'I will **start** by reading the file.\n\n- first\n- second\n\n```ts\nconst a = 1\n```\n\nDone.'
const plan = '1. Read the config\n2. Change the port\n\n3. Restart the daemon'
const summary = 'This session continues an earlier one.\n\n1. Primary request: redesign the row.\n2. Pending: persist the summary.'
const suggestions = [
  { type: 'addRules', behavior: 'allow', rules: [{ toolName: 'Bash', ruleContent: 'bun run typecheck:*' }] },
  { type: 'addDirectories', directories: ['/tmp/a', '/tmp/b'] },
  { type: 'setMode', mode: 'acceptEdits' },
]

export const ReactAssistant: Story = { render: () => <AssistantMessageContent content={reply} /> }
export const PortAssistant: Story = {
  render: () => <Island component={MessageContentDemo} props={{ kind: 'assistant', content: reply }} />,
}
export const ReactThinking: Story = {
  render: () => <AssistantMessageContent content={`<thinking>x</thinking>${reply}`} isThinking />,
}
export const PortThinking: Story = {
  render: () => <Island component={MessageContentDemo} props={{ kind: 'thinking', content: `<thinking>x</thinking>${reply}` }} />,
}
export const ReactUser: Story = { render: () => <UserMessageContent content={'Please fix\nthe bug\n\nthanks'} /> }
export const PortUser: Story = {
  render: () => <Island component={MessageContentDemo} props={{ kind: 'user', content: 'Please fix\nthe bug\n\nthanks' }} />,
}

export const ReactExitPlanPending: Story = {
  render: () => <ExitPlanModeToolCallContent toolInput={{ plan }} approvalStatus="pending" />,
}
export const PortExitPlanPending: Story = {
  render: () => <Island component={ExitPlanDemo} props={{ plan, approvalStatus: 'pending' }} />,
}
export const ReactExitPlanDone: Story = {
  render: () => <ExitPlanModeToolCallContent toolInput={{ plan }} approvalStatus="approved" isCompleted />,
}
export const PortExitPlanDone: Story = {
  render: () => <Island component={ExitPlanDemo} props={{ plan, approvalStatus: 'approved', isCompleted: true }} />,
}
export const ReactExitPlanDenied: Story = {
  render: () => (
    <ExitPlanModeToolCallContent toolInput={{ plan }} approvalStatus="denied" isCompleted toolResultContent="Not now" />
  ),
}
export const PortExitPlanDenied: Story = {
  render: () => (
    <Island component={ExitPlanDemo} props={{ plan, approvalStatus: 'denied', isCompleted: true, toolResultContent: 'Not now' }} />
  ),
}

const ReactCompaction = ({ withSummary, isFocused }: { withSummary: boolean; isFocused?: boolean }) => {
  const [expanded, setExpanded] = useState(false)
  return (
    <ContextCompactionRow
      payload={{ trigger: 'manual', preTokens: 98754, postTokens: 4120, durationMs: 82016 }}
      summary={withSummary ? summary : undefined}
      isFocused={isFocused}
      isSummaryExpanded={expanded}
      onToggleSummary={withSummary ? () => setExpanded((v) => !v) : undefined}
    />
  )
}
const compactionPayload = { trigger: 'manual', preTokens: 98754, postTokens: 4120, durationMs: 82016 } as const

export const ReactCompactionPlain: Story = { render: () => <ReactCompaction withSummary={false} /> }
export const PortCompactionPlain: Story = {
  render: () => <Island component={CompactionRowDemo} props={{ payload: compactionPayload }} />,
}
export const ReactCompactionFocused: Story = { render: () => <ReactCompaction withSummary={false} isFocused /> }
export const PortCompactionFocused: Story = {
  render: () => <Island component={CompactionRowDemo} props={{ payload: compactionPayload, isFocused: true }} />,
}
export const ReactCompactionSummary: Story = { render: () => <ReactCompaction withSummary /> }
export const PortCompactionSummary: Story = {
  render: () => <Island component={CompactionRowDemo} props={{ payload: compactionPayload, summary }} />,
}

const noop = () => undefined
const ReactApproval = (props: Partial<React.ComponentProps<typeof ApprovalWrapper>>) => (
  <ApprovalWrapper approvalStatus="pending" onApprove={noop} onStartDeny={noop} {...props}>
    <div className="text-sm">Run bun run typecheck</div>
  </ApprovalWrapper>
)

export const ReactApprovalPending: Story = { render: () => <ReactApproval /> }
export const PortApprovalPending: Story = {
  render: () => <Island component={ApprovalWrapperDemo} props={{ approvalStatus: 'pending' }} />,
}
export const ReactApprovalSuggestions: Story = {
  render: () => <ReactApproval suggestions={suggestions} onApproveWithSuggestions={noop} />,
}
export const PortApprovalSuggestions: Story = {
  render: () => (
    <Island component={ApprovalWrapperDemo} props={{ approvalStatus: 'pending', suggestions, withSuggestionHandler: true }} />
  ),
}
export const ReactApprovalApproving: Story = { render: () => <ReactApproval isApproving /> }
export const PortApprovalApproving: Story = {
  render: () => <Island component={ApprovalWrapperDemo} props={{ approvalStatus: 'pending', isApproving: true }} />,
}
export const ReactApprovalDenying: Story = { render: () => <ReactApproval isDenying hasDenyFeedback /> }
export const PortApprovalDenying: Story = {
  render: () => (
    <Island component={ApprovalWrapperDemo} props={{ approvalStatus: 'pending', isDenying: true, hasDenyFeedback: true }} />
  ),
}
export const ReactApprovalDenyEmpty: Story = { render: () => <ReactApproval isDenying /> }
export const PortApprovalDenyEmpty: Story = {
  render: () => <Island component={ApprovalWrapperDemo} props={{ approvalStatus: 'pending', isDenying: true }} />,
}
export const ReactApprovalHidden: Story = { render: () => <ReactApproval isActionsHidden /> }
export const PortApprovalHidden: Story = {
  render: () => <Island component={ApprovalWrapperDemo} props={{ approvalStatus: 'pending', isActionsHidden: true }} />,
}
export const ReactApprovalApproved: Story = { render: () => <ReactApproval approvalStatus="approved" /> }
export const PortApprovalApproved: Story = {
  render: () => <Island component={ApprovalWrapperDemo} props={{ approvalStatus: 'approved' }} />,
}

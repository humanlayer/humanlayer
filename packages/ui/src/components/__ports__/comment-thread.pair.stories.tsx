import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { CommentThread } from '../comment-thread'
import {
  COMMENT_THREAD_PAIR_USER,
  COMMENT_THREAD_PAIR_USERS,
  CommentThreadPairDemo,
  type CommentThreadPairScenarioName,
  scenarioOf,
  seedScenario,
} from './comment-thread.pair.ui'

const meta = { title: 'Ports/CommentThread', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => undefined

const ReactThread = ({ name }: { name: CommentThreadPairScenarioName }) => {
  seedScenario(name)
  const scenario = scenarioOf(name)
  return (
    <div className="w-80">
      <CommentThread
        rootComment={scenario.root}
        replies={scenario.replies}
        onReply={noop}
        onDelete={noop}
        onEdit={scenario.canEdit ? noop : undefined}
        onResolve={scenario.canResolve ? noop : undefined}
        onUnresolve={scenario.canUnresolve ? noop : undefined}
        onCollapse={scenario.canCollapse ? noop : undefined}
        onAppendToAgentInput={scenario.canAppendToAgentInput ? noop : undefined}
        currentUserId={COMMENT_THREAD_PAIR_USER}
        userLookup={COMMENT_THREAD_PAIR_USERS}
        isOutdated={scenario.isOutdated}
      />
    </div>
  )
}

const PortThread = ({ name }: { name: CommentThreadPairScenarioName }) => {
  seedScenario(name)
  return <Island component={CommentThreadPairDemo} props={{ scenario: name }} islandKey={`thread-${name}`} />
}

export const ReactSingle: Story = { render: () => <ReactThread name="single" /> }
export const PortSingle: Story = { render: () => <PortThread name="single" /> }
export const ReactReplies: Story = { render: () => <ReactThread name="replies" /> }
export const PortReplies: Story = { render: () => <PortThread name="replies" /> }
export const ReactManyReplies: Story = { render: () => <ReactThread name="many" /> }
export const PortManyReplies: Story = { render: () => <PortThread name="many" /> }
export const ReactResolved: Story = { render: () => <ReactThread name="resolved" /> }
export const PortResolved: Story = { render: () => <PortThread name="resolved" /> }
export const ReactOutdated: Story = { render: () => <ReactThread name="outdated" /> }
export const PortOutdated: Story = { render: () => <PortThread name="outdated" /> }
export const ReactActions: Story = { render: () => <ReactThread name="actions" /> }
export const PortActions: Story = { render: () => <PortThread name="actions" /> }
export const ReactSavedDraft: Story = { render: () => <ReactThread name="draft" /> }
export const PortSavedDraft: Story = { render: () => <PortThread name="draft" /> }

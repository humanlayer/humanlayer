import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { CommentCard, CommentEditForm } from '../comment-card'
import {
  COMMENT_CARD_PAIR_USER,
  CommentCardPairDemo,
  type CommentCardPairScenarioName,
  CommentEditFormPairDemo,
  scenarioOf,
  seedScenario,
} from './comment-card.pair.ui'

const meta = { title: 'Ports/CommentCard', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => undefined

const ReactCard = ({ name }: { name: CommentCardPairScenarioName }) => {
  seedScenario(name)
  const scenario = scenarioOf(name)
  const { flags } = scenario
  return (
    <div className="w-80 rounded-md border bg-card">
      <CommentCard
        comment={scenario.comment}
        currentUserId={COMMENT_CARD_PAIR_USER}
        authorDisplayName={scenario.authorDisplayName}
        isReply={scenario.isReply}
        hideHighlightedText={scenario.hideHighlightedText}
        isOutdated={scenario.isOutdated}
        onEdit={flags.canEdit ? noop : undefined}
        onDelete={flags.canDelete ? noop : undefined}
        onResolve={flags.canResolve ? noop : undefined}
        onUnresolve={flags.canUnresolve ? noop : undefined}
        onCollapse={flags.canCollapse ? noop : undefined}
        onCopyThreadForLlm={flags.canCopyThreadForLlm ? noop : undefined}
        onAppendToAgentInput={flags.canAppendToAgentInput ? noop : undefined}
        onSendThreadToAgent={flags.canSendThreadToAgent ? noop : undefined}
        onSendThreadToAgentAndResolve={flags.canSendThreadToAgentAndResolve ? noop : undefined}
      />
    </div>
  )
}

const PortCard = ({ name }: { name: CommentCardPairScenarioName }) => {
  seedScenario(name)
  return <Island component={CommentCardPairDemo} props={{ scenario: name }} islandKey={`card-${name}`} />
}

export const ReactOwn: Story = { render: () => <ReactCard name="own" /> }
export const PortOwn: Story = { render: () => <PortCard name="own" /> }
export const ReactReply: Story = { render: () => <ReactCard name="reply" /> }
export const PortReply: Story = { render: () => <PortCard name="reply" /> }
export const ReactAgentOutdated: Story = { render: () => <ReactCard name="agent" /> }
export const PortAgentOutdated: Story = { render: () => <PortCard name="agent" /> }
export const ReactResolved: Story = { render: () => <ReactCard name="resolved" /> }
export const PortResolved: Story = { render: () => <PortCard name="resolved" /> }
export const ReactLong: Story = { render: () => <ReactCard name="long" /> }
export const PortLong: Story = { render: () => <PortCard name="long" /> }
export const ReactEditInProgress: Story = { render: () => <ReactCard name="draft" /> }
export const PortEditInProgress: Story = { render: () => <PortCard name="draft" /> }

const reactForm = (isReply: boolean) => (
  <div className="w-80 rounded-md border bg-card p-3">
    <CommentEditForm commentId="pair-edit-form" initialText="Original comment text." isReply={isReply} onCancel={noop} onSubmit={noop} />
  </div>
)

export const ReactEditForm: Story = { render: () => reactForm(false) }
export const PortEditForm: Story = {
  render: () => <Island component={CommentEditFormPairDemo} props={{ isReply: false }} islandKey="edit-form" />,
}
export const ReactEditFormReply: Story = { render: () => reactForm(true) }
export const PortEditFormReply: Story = {
  render: () => <Island component={CommentEditFormPairDemo} props={{ isReply: true }} islandKey="edit-form-reply" />,
}

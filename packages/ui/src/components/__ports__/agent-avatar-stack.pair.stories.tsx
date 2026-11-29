import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { AgentAvatarStack } from '../agent-avatar-stack'
import { AGENT_AVATAR_PAIR_IMAGE, AgentAvatarStackPairDemo } from './agent-avatar-stack.pair.ui'

const meta = { title: 'Ports/AgentAvatarStack', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactDemo = () => (
  <div className="flex items-center gap-6 p-8">
    <AgentAvatarStack
      authorDisplayName="Ada Lovelace"
      authorAvatarUrl={AGENT_AVATAR_PAIR_IMAGE}
      authorFallbackId="user_ada"
      avatarClassName="size-5"
    />
    <AgentAvatarStack authorFallbackId="user_grace" avatarClassName="size-4" withTooltip={false} />
    <AgentAvatarStack
      authorDisplayName="Linus Torvalds"
      authorAvatarUrl="data:image/png;base64,broken"
      authorFallbackId="user_linus"
      avatarClassName="size-5"
      withTooltip={false}
    />
  </div>
)

export const ReactAll: Story = { render: () => <ReactDemo /> }
export const PortAll: Story = { render: () => <Island component={AgentAvatarStackPairDemo} props={{}} /> }

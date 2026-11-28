import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from '../avatar'
import { AVATAR_PAIR_IMAGE, AvatarPairDemo } from './avatar.pair.ui'

const meta = { title: 'Ports/Avatar', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function ReactDemo() {
  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center gap-3">
        <Avatar>
          <AvatarImage src={AVATAR_PAIR_IMAGE} alt="Loaded" />
          <AvatarFallback>LO</AvatarFallback>
        </Avatar>
        <Avatar>
          <AvatarImage src="data:image/png;base64,broken" alt="Broken" />
          <AvatarFallback>BR</AvatarFallback>
        </Avatar>
        <Avatar className="size-12 text-lg">
          <AvatarFallback>NO</AvatarFallback>
        </Avatar>
        <Avatar className="rounded-full">
          <AvatarFallback>RD</AvatarFallback>
        </Avatar>
      </div>
      <AvatarGroup>
        {['A', 'B', 'C'].map((initials) => (
          <Avatar key={initials} className="rounded-full">
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
        ))}
        <AvatarGroupCount>+3</AvatarGroupCount>
      </AvatarGroup>
    </div>
  )
}

export const ReactAll: Story = { render: () => <ReactDemo /> }

export const PortAll: Story = { render: () => <Island component={AvatarPairDemo} props={{}} /> }

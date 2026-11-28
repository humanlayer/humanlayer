import type { Meta, StoryObj } from '@storybook/react'
import { Zap } from 'lucide-react'

import { Island } from '../../effect-ui/Island'
import { Button } from '../button'
import { ButtonPairDemo } from './button.pair.ui'

const meta = { title: 'Ports/Button', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactAll: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2 p-4">
      <Button variant="default">Default</Button>
      <Button variant="destructive">Destructive</Button>
      <Button variant="outline">Outline</Button>
      <Button variant="secondary">Secondary</Button>
      <Button variant="ghost">Ghost</Button>
      <Button variant="link">Link</Button>
      <Button variant="loud-success-cta">Success</Button>
      <Button size="xs">Xs</Button>
      <Button size="sm">Sm</Button>
      <Button size="lg">Lg</Button>
      <Button size="icon">
        <Zap className="size-4" />
      </Button>
      <Button variant="outline">
        <Zap />
        With icon
      </Button>
      <Button className="w-40" disabled>
        Disabled
      </Button>
      <Button asChild>
        <a href="#link">As link</a>
      </Button>
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={ButtonPairDemo} props={{}} /> }

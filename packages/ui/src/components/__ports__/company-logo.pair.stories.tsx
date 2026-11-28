import type { Meta, StoryObj } from '@storybook/react'
import { Island } from '../../effect-ui/Island'
import { CompanyLogo } from '../company-logo'
import { CompanyLogoDemo } from './company-logo.pair.ui'

const meta = {
  title: 'Ports/CompanyLogo',
  parameters: { layout: 'centered' },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const ReactDefault: Story = {
  render: () => (
    <div className="flex gap-4">
      <CompanyLogo domain="anthropic.com" className="h-8 w-8" />
      <CompanyLogo domain="github.com" />
    </div>
  ),
}

export const PortDefault: Story = {
  render: () => <Island component={CompanyLogoDemo} props={{}} />,
}

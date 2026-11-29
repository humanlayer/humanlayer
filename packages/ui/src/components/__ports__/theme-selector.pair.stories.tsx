import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { ThemeSelector } from '../theme-selector'
import { ThemeSelector as ThemeSelectorUi } from '../theme-selector.ui'

const meta = { title: 'Ports/ThemeSelector', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const frame = (children: React.ReactNode) => <div className="flex h-[300px] w-[320px] justify-end p-8">{children}</div>

export const ReactDefault: Story = {
  render: () => frame(<ThemeSelector enableHotkeys showTooltip />),
}
export const PortDefault: Story = {
  render: () => frame(<Island component={ThemeSelectorUi} props={{ enableHotkeys: true, showTooltip: true }} />),
}

export const ReactNoTooltip: Story = {
  render: () => frame(<ThemeSelector showTooltip={false} />),
}
export const PortNoTooltip: Story = {
  render: () => frame(<Island component={ThemeSelectorUi} props={{ showTooltip: false }} />),
}

import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { SlashCommandList, type SlashCommand } from '../slash-command-list'
import { SlashCommandList as SlashCommandListUi } from '../slash-command-list.ui'

const meta = { title: 'Ports/SlashCommandList', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const COMMANDS: SlashCommand[] = [
  { name: '/help', source: 'global' },
  { name: '/clear', source: 'global', description: 'Clear the conversation' },
  { name: '/research', source: 'local', description: 'Research the codebase before planning anything at all' },
  { name: '/implement', source: 'local' },
  { name: '/cl:research_codebase', source: 'bundled', description: 'Bundled research' },
]

const frame = (children: React.ReactNode) => (
  <div className="w-[300px] border rounded-md shadow-lg bg-popover">{children}</div>
)

export const ReactDefault: Story = {
  render: () => frame(<SlashCommandList commands={COMMANDS} onSelect={() => undefined} />),
}
export const PortDefault: Story = {
  render: () => frame(<Island component={SlashCommandListUi} props={{ commands: COMMANDS }} />),
}

export const ReactLoading: Story = {
  render: () => frame(<SlashCommandList commands={[]} isLoading onSelect={() => undefined} />),
}
export const PortLoading: Story = {
  render: () => frame(<Island component={SlashCommandListUi} props={{ commands: [], isLoading: true }} />),
}

export const ReactError: Story = {
  render: () => frame(<SlashCommandList commands={[]} error="Failed to load commands" onSelect={() => undefined} />),
}
export const PortError: Story = {
  render: () => frame(<Island component={SlashCommandListUi} props={{ commands: [], error: 'Failed to load commands' }} />),
}

export const ReactEmptyHint: Story = {
  render: () => frame(<SlashCommandList commands={[]} showSkillsHint onSelect={() => undefined} />),
}
export const PortEmptyHint: Story = {
  render: () => frame(<Island component={SlashCommandListUi} props={{ commands: [], showSkillsHint: true }} />),
}

export const ReactHint: Story = {
  render: () => frame(<SlashCommandList commands={COMMANDS} showSkillsHint onSelect={() => undefined} />),
}
export const PortHint: Story = {
  render: () => frame(<Island component={SlashCommandListUi} props={{ commands: COMMANDS, showSkillsHint: true }} />),
}

const MANY: SlashCommand[] = Array.from({ length: 16 }, (_, index) => ({
  name: `/command-${index}`,
  source: index % 2 === 0 ? 'local' : 'global',
  description: `Description ${index}`,
}))
export const ReactMany: Story = {
  render: () => frame(<SlashCommandList commands={MANY} onSelect={() => undefined} />),
}
export const PortMany: Story = {
  render: () => frame(<Island component={SlashCommandListUi} props={{ commands: MANY }} />),
}

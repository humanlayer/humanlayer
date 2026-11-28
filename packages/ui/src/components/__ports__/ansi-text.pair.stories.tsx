import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { AnsiText } from '../../lib/ansi-parser'
import { ANSI_SAMPLE, AnsiTextPairDemo } from './ansi-text.pair.ui'

const meta = { title: 'Ports/AnsiText', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

export const ReactDefault: Story = {
  render: () => (
    <pre className="p-4 font-mono text-sm whitespace-pre-wrap">
      <AnsiText content={ANSI_SAMPLE} />
    </pre>
  ),
}
export const PortDefault: Story = { render: () => <Island component={AnsiTextPairDemo} props={{}} /> }

import type { Meta, StoryObj } from '@storybook/react-vite'
import { Island } from '../../effect-ui/Island'
import { AgentPreview } from '../conversation-stream/agent-preview'
import { AgentPreviewCases, AgentPreviewPair } from './agent-preview.pair.ui'

const meta = {
  title: 'Ports/AgentPreview',
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div className="w-[360px] p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

const react = (key: keyof typeof AgentPreviewCases): Story => ({
  render: () => <AgentPreview {...AgentPreviewCases[key]} />,
})

const port = (key: keyof typeof AgentPreviewCases): Story => ({
  render: () => <Island component={AgentPreviewPair} props={AgentPreviewCases[key]} />,
})

export const ReactBash = react('Bash')
export const PortBash = port('Bash')
export const ReactRead = react('Read')
export const PortRead = port('Read')
export const ReactWrite = react('Write')
export const PortWrite = port('Write')
export const ReactGrep = react('Grep')
export const PortGrep = port('Grep')
export const ReactTask = react('Task')
export const PortTask = port('Task')
export const ReactUnknown = react('Unknown')
export const PortUnknown = port('Unknown')
export const ReactAssistant = react('Assistant')
export const PortAssistant = port('Assistant')
export const ReactUser = react('User')
export const PortUser = port('User')
export const ReactEmpty = react('Empty')
export const PortEmpty = port('Empty')

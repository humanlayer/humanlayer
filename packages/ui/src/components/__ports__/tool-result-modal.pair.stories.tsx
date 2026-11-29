import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { ToolResultModal } from '../conversation-stream/tool-result-modal'
import { modalEvents, type ToolResultModalCase, ToolResultModalPairDemo } from './tool-result-modal.pair.ui'

const meta = { title: 'Ports/ToolResultModal', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactDemo = ({ id }: { id: ToolResultModalCase }) => {
  const [open, setOpen] = useState(true)
  const events = modalEvents(id)
  return (
    <ToolResultModal
      toolCall={open ? events.toolCall : null}
      toolResult={open ? events.toolResult : null}
      workingDir="/repo"
      onClose={() => setOpen(false)}
      onOpenFile={() => {}}
      footer={<span>Esc to close</span>}
    />
  )
}

const react = (id: ToolResultModalCase): Story => ({ render: () => <ReactDemo id={id} /> })
const port = (id: ToolResultModalCase): Story => ({
  render: () => <Island component={ToolResultModalPairDemo} props={{ id }} />,
})

export const ReactBash = react('Bash')
export const PortBash = port('Bash')
export const ReactBashAnsi = react('BashAnsi')
export const PortBashAnsi = port('BashAnsi')
export const ReactEdit = react('Edit')
export const PortEdit = port('Edit')
export const ReactMultiEdit = react('MultiEdit')
export const PortMultiEdit = port('MultiEdit')
export const ReactSubagent = react('Subagent')
export const PortSubagent = port('Subagent')
export const ReactMcp = react('Mcp')
export const PortMcp = port('Mcp')
export const ReactInProgress = react('InProgress')
export const PortInProgress = port('InProgress')

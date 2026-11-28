import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../collapsible'
import { CollapsiblePairDemo } from './collapsible.pair.ui'

const meta = { title: 'Ports/Collapsible', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactCollapsible = ({
  defaultOpen,
  open,
  disabled,
}: {
  defaultOpen?: boolean
  open?: boolean
  disabled?: boolean
}) => (
  <Collapsible defaultOpen={defaultOpen} open={open} disabled={disabled} className="w-80 space-y-2">
    <CollapsibleTrigger className="flex w-full items-center justify-between rounded-md border border-border bg-muted/20 px-3 py-2 text-left text-xs font-medium uppercase tracking-wide">
      Toggle section
    </CollapsibleTrigger>
    <CollapsibleContent className="rounded-md border border-border p-3 text-sm">
      Collapsible body text that appears while the section is open.
    </CollapsibleContent>
  </Collapsible>
)

export const ReactClosed: Story = { render: () => <ReactCollapsible /> }
export const PortClosed: Story = { render: () => <Island component={CollapsiblePairDemo} props={{}} /> }
export const ReactOpen: Story = { render: () => <ReactCollapsible defaultOpen /> }
export const PortOpen: Story = {
  render: () => <Island component={CollapsiblePairDemo} props={{ defaultOpen: true }} />,
}
export const ReactControlledOpen: Story = { render: () => <ReactCollapsible open /> }
export const PortControlledOpen: Story = {
  render: () => <Island component={CollapsiblePairDemo} props={{ open: true }} />,
}
export const ReactDisabled: Story = { render: () => <ReactCollapsible disabled /> }
export const PortDisabled: Story = {
  render: () => <Island component={CollapsiblePairDemo} props={{ disabled: true }} />,
}

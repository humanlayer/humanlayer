import type { Meta, StoryObj } from '@storybook/react'

import '../../artifact-viewer-v2/artifact-viewer-v2.css'
import { BulkDeliveryControl } from '../../artifact-viewer-v2/delivery/BulkDeliveryControl'
import { ThreadDeliveryControl } from '../../artifact-viewer-v2/delivery/ThreadDeliveryControl'
import { Island } from '../../effect-ui/Island'
import { DeliveryControlsDemo, type DeliveryControlsVariant } from './delivery-controls.pair.ui'

const meta = { title: 'Ports/DeliveryControls', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}
const send = { kind: 'send', sessionId: 'session-1' } as const
const queue = { kind: 'queue', sessionId: 'session-1' } as const

const port = (variant: typeof DeliveryControlsVariant.Type): Story => ({
  render: () => <Island component={DeliveryControlsDemo} props={{ variant }} />,
})

const bulk = (props: Partial<React.ComponentProps<typeof BulkDeliveryControl>>, width = 'w-72') => (
  <div className={`${width} p-4`}>
    <BulkDeliveryControl
      capability={send}
      mode="send-and-resolve"
      count={4}
      onDeliver={noop}
      onModeChange={noop}
      {...(props as object)}
    />
  </div>
)

const thread = (props: Partial<React.ComponentProps<typeof ThreadDeliveryControl>>, className = 'w-72') => (
  <div className={`${className} p-4`}>
    <ThreadDeliveryControl capability={send} onDeliver={noop} onModeChange={noop} {...(props as object)} />
  </div>
)

export const ReactBulkSendAndResolve: Story = { render: () => bulk({}) }
export const PortBulkSendAndResolve = port('bulk-send-and-resolve')
export const ReactBulkSend: Story = { render: () => bulk({ mode: 'send' }) }
export const PortBulkSend = port('bulk-send')
export const ReactBulkQueuedPending: Story = { render: () => bulk({ capability: queue, pending: true }) }
export const PortBulkQueuedPending = port('bulk-queued-pending')
export const ReactBulkCopy: Story = {
  render: () => bulk({ capability: { kind: 'copy' }, onCopy: noop, onDeliver: undefined, onModeChange: undefined, mode: 'send' }),
}
export const PortBulkCopy = port('bulk-copy')
export const ReactBulkError: Story = { render: () => bulk({ error: 'Feedback could not be delivered.' }) }
export const PortBulkError = port('bulk-error')
export const ReactBulkRecovery: Story = {
  render: () => bulk({ error: 'Sent, but comments could not be resolved.', onResolveSentComments: noop }),
}
export const PortBulkRecovery = port('bulk-recovery')
export const ReactBulkNarrow: Story = { render: () => bulk({ isNarrow: true }, 'w-56') }
export const PortBulkNarrow = port('bulk-narrow')
export const ReactBulkMenuOnly: Story = { render: () => bulk({ menuOnly: true }) }
export const PortBulkMenuOnly = port('bulk-menu-only')
export const ReactBulkMenuOnlyPending: Story = { render: () => bulk({ menuOnly: true, pending: true }) }
export const PortBulkMenuOnlyPending = port('bulk-menu-only-pending')

export const ReactThreadSend: Story = { render: () => thread({}) }
export const PortThreadSend = port('thread-send')
export const ReactThreadSendResolveMode: Story = { render: () => thread({ mode: 'send-and-resolve' }) }
export const PortThreadSendResolveMode = port('thread-send-resolve-mode')
export const ReactThreadPending: Story = { render: () => thread({ pending: true }) }
export const PortThreadPending = port('thread-pending')
export const ReactThreadCopy: Story = {
  render: () => thread({ capability: { kind: 'copy' }, onCopy: noop, onDeliver: undefined, onModeChange: undefined }),
}
export const PortThreadCopy = port('thread-copy')
export const ReactThreadError: Story = { render: () => thread({ error: 'Feedback could not be delivered.' }) }
export const PortThreadError = port('thread-error')
export const ReactThreadCompact: Story = { render: () => thread({ compact: true }, '@container w-72') }
export const PortThreadCompact = port('thread-compact')
export const ReactThreadCompactNarrow: Story = { render: () => thread({ compact: true }, '@container w-[12rem]') }
export const PortThreadCompactNarrow = port('thread-compact-narrow')
export const ReactThreadNoModeMenu: Story = { render: () => thread({ onModeChange: undefined }) }
export const PortThreadNoModeMenu = port('thread-no-mode-menu')

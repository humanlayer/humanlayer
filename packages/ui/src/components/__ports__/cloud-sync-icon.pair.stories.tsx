import type { Meta, StoryObj } from '@storybook/react-vite'
import { Island } from '../../effect-ui/Island'
import { CloudDownloadSyncIcon, CloudSyncIcon } from '../cloud-sync-icon'
import { CloudSyncIconPair } from './cloud-sync-icon.pair.ui'

const meta = { title: 'Ports/CloudSyncIcon', parameters: { layout: 'centered' } } satisfies Meta

export default meta

type Story = StoryObj<typeof meta>

export const ReactSync: Story = { render: () => <CloudSyncIcon size={48} className="text-primary" /> }
export const PortSync: Story = {
  render: () => <Island component={CloudSyncIconPair} props={{ kind: 'sync', size: 48, class: 'text-primary' }} />,
}
export const ReactDownload: Story = { render: () => <CloudDownloadSyncIcon /> }
export const PortDownload: Story = {
  render: () => <Island component={CloudSyncIconPair} props={{ kind: 'download' }} />,
}

import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { WorkspaceTabPure, type WorkspaceTreeNode } from '../workspace-tab-pure'
import { WorkspaceTabPurePairDemo } from './workspace-tab-pure.pair.ui'

const meta = {
  title: 'Ports/WorkspaceTabPure',
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <div className="h-[480px] w-[320px] border p-3">
        <Story />
      </div>
    ),
  ],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const NODES: WorkspaceTreeNode[] = [
  { id: 'workspace-root', label: '~/.humanlayer/workspaces/core-1349-multi-repo/', kind: 'root' },
  { id: 'repo:syncopate', label: 'syncopate/', description: 'HumanLayer monorepo', primary: true, kind: 'repo' },
  { id: 'repo:agentlayer', label: 'agentlayer/', description: 'AgentLayer SDK & agent packages', kind: 'repo' },
  { id: 'repo:metalytics', label: 'metalytics/', kind: 'repo' },
]
const RAW_STATE = JSON.stringify({ workspaceBaseDirectory: '~/.humanlayer/workspaces/core-1349', repos: [] }, null, 2)

export const ReactDefault: Story = { render: () => <WorkspaceTabPure nodes={NODES} rawState={RAW_STATE} /> }
export const PortDefault: Story = {
  render: () => <Island component={WorkspaceTabPurePairDemo} props={{ nodes: NODES, rawState: RAW_STATE }} />,
}
export const ReactInteractive: Story = {
  render: () => (
    <WorkspaceTabPure
      nodes={NODES}
      rawState={RAW_STATE}
      onNodeClick={() => {}}
      onCopyNode={() => {}}
      renderRepoSuffix={(node) => (node.primary ? <span className="text-xs text-muted-foreground">suffix</span> : null)}
      renderRepoDetails={(node) => (node.primary ? <div className="pl-6 text-xs text-muted-foreground">details</div> : null)}
    />
  ),
}
export const PortInteractive: Story = {
  render: () => (
    <Island component={WorkspaceTabPurePairDemo} props={{ nodes: NODES, rawState: RAW_STATE, interactive: true }} />
  ),
}

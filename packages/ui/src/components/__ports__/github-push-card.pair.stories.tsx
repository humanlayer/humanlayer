import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { GitHubPushCard, type GitHubPushCardState } from '../conversation-stream/github-push-card'
import { GitHubPushCardDemo } from './github-push-card.pair.ui'

const meta = { title: 'Ports/GitHubPushCard' } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const notConnected: GitHubPushCardState = {
  kind: 'not_connected',
  branch: 'fix-flaky-retry',
  repoFullName: 'humanlayer/syncopate',
}
const draft: GitHubPushCardState = {
  kind: 'pull_request',
  branch: 'fix-flaky-retry',
  number: 2611,
  isDraft: true,
  checkCount: 12,
}
const uncounted: GitHubPushCardState = {
  kind: 'pull_request',
  branch: 'fix-flaky-retry',
  number: 2611,
  isDraft: false,
  checkCount: null,
}
const oneCheck: GitHubPushCardState = { ...uncounted, checkCount: 1 }

const reactCard = (state: GitHubPushCardState) => (
  <GitHubPushCard state={state} onConnect={() => undefined} onLater={() => undefined} onOpenGitHubTab={() => undefined} />
)
const portCard = (state: GitHubPushCardState) => <Island component={GitHubPushCardDemo} props={{ state }} />

export const ReactNotConnected: Story = { render: () => reactCard(notConnected) }
export const PortNotConnected: Story = { render: () => portCard(notConnected) }
export const ReactDraft: Story = { render: () => reactCard(draft) }
export const PortDraft: Story = { render: () => portCard(draft) }
export const ReactUncounted: Story = { render: () => reactCard(uncounted) }
export const PortUncounted: Story = { render: () => portCard(uncounted) }
export const ReactOneCheck: Story = { render: () => reactCard(oneCheck) }
export const PortOneCheck: Story = { render: () => portCard(oneCheck) }

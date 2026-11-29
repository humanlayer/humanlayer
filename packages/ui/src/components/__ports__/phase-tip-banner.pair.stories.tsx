import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { PhaseTipBanner } from '../phase-tip-banner'
import { PhaseTipBannerPairDemo } from './phase-tip-banner.pair.ui'

const meta = { title: 'Ports/PhaseTipBanner', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="w-64 border border-border rounded p-0 bg-card">{children}</div>
)

export const ReactResearchQuestions: Story = {
  render: () => (
    <Frame>
      <PhaseTipBanner phase="research-questions" onDontShowAgain={noop} />
    </Frame>
  ),
}
export const PortResearchQuestions: Story = {
  render: () => (
    <Frame>
      <Island component={PhaseTipBannerPairDemo} props={{ phase: 'research-questions', dismissible: true }} />
    </Frame>
  ),
}

export const ReactResearch: Story = {
  render: () => (
    <Frame>
      <PhaseTipBanner phase="research" onDontShowAgain={noop} />
    </Frame>
  ),
}
export const PortResearch: Story = {
  render: () => (
    <Frame>
      <Island component={PhaseTipBannerPairDemo} props={{ phase: 'research', dismissible: true }} />
    </Frame>
  ),
}

export const ReactDesign: Story = {
  render: () => (
    <Frame>
      <PhaseTipBanner phase="design" onDontShowAgain={noop} />
    </Frame>
  ),
}
export const PortDesign: Story = {
  render: () => (
    <Frame>
      <Island component={PhaseTipBannerPairDemo} props={{ phase: 'design', dismissible: true }} />
    </Frame>
  ),
}

export const ReactStructure: Story = {
  render: () => (
    <Frame>
      <PhaseTipBanner phase="structure" onDontShowAgain={noop} />
    </Frame>
  ),
}
export const PortStructure: Story = {
  render: () => (
    <Frame>
      <Island component={PhaseTipBannerPairDemo} props={{ phase: 'structure', dismissible: true }} />
    </Frame>
  ),
}

export const ReactPlan: Story = {
  render: () => (
    <Frame>
      <PhaseTipBanner phase="plan" onDontShowAgain={noop} />
    </Frame>
  ),
}
export const PortPlan: Story = {
  render: () => (
    <Frame>
      <Island component={PhaseTipBannerPairDemo} props={{ phase: 'plan', dismissible: true }} />
    </Frame>
  ),
}

export const ReactWorktreeSetup: Story = {
  render: () => (
    <Frame>
      <PhaseTipBanner phase="worktree-setup" onDontShowAgain={noop} />
    </Frame>
  ),
}
export const PortWorktreeSetup: Story = {
  render: () => (
    <Frame>
      <Island component={PhaseTipBannerPairDemo} props={{ phase: 'worktree-setup', dismissible: true }} />
    </Frame>
  ),
}

export const ReactImplementation: Story = {
  render: () => (
    <Frame>
      <PhaseTipBanner phase="implementation" onDontShowAgain={noop} />
    </Frame>
  ),
}
export const PortImplementation: Story = {
  render: () => (
    <Frame>
      <Island component={PhaseTipBannerPairDemo} props={{ phase: 'implementation', dismissible: true }} />
    </Frame>
  ),
}

export const ReactDescribePr: Story = {
  render: () => (
    <Frame>
      <PhaseTipBanner phase="describe-pr" onDontShowAgain={noop} />
    </Frame>
  ),
}
export const PortDescribePr: Story = {
  render: () => (
    <Frame>
      <Island component={PhaseTipBannerPairDemo} props={{ phase: 'describe-pr', dismissible: true }} />
    </Frame>
  ),
}

export const ReactWithoutButton: Story = {
  render: () => (
    <Frame>
      <PhaseTipBanner phase="design" />
    </Frame>
  ),
}
export const PortWithoutButton: Story = {
  render: () => (
    <Frame>
      <Island component={PhaseTipBannerPairDemo} props={{ phase: 'design', dismissible: false }} />
    </Frame>
  ),
}

export const ReactUnknownPhase: Story = {
  render: () => (
    <Frame>
      <PhaseTipBanner phase="nonexistent" onDontShowAgain={noop} />
    </Frame>
  ),
}
export const PortUnknownPhase: Story = {
  render: () => (
    <Frame>
      <Island component={PhaseTipBannerPairDemo} props={{ phase: 'nonexistent', dismissible: true }} />
    </Frame>
  ),
}

import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { PhaseTipModal } from '../phase-tip-modal'
import { PhaseTipModalPairDemo } from './phase-tip-modal.pair.ui'

const meta = { title: 'Ports/PhaseTipModal', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const ReactModal = ({ phase, open }: { phase: string; open: boolean }) => (
  <div>
    <PhaseTipModal
      open={open}
      phase={phase}
      onOpenChange={noop}
      onClose={noop}
      onDontShowPhase={noop}
      onNeverShowTips={noop}
    />
  </div>
)

export const ReactResearch: Story = { render: () => <ReactModal phase="research" open /> }
export const PortResearch: Story = {
  render: () => <Island component={PhaseTipModalPairDemo} props={{ phase: 'research', open: true }} />,
}
export const ReactImplementation: Story = { render: () => <ReactModal phase="implementation" open /> }
export const PortImplementation: Story = {
  render: () => <Island component={PhaseTipModalPairDemo} props={{ phase: 'implementation', open: true }} />,
}
export const ReactResearchQuestions: Story = { render: () => <ReactModal phase="research-questions" open /> }
export const PortResearchQuestions: Story = {
  render: () => <Island component={PhaseTipModalPairDemo} props={{ phase: 'research-questions', open: true }} />,
}
export const ReactClosed: Story = { render: () => <ReactModal phase="design" open={false} /> }
export const PortClosed: Story = {
  render: () => <Island component={PhaseTipModalPairDemo} props={{ phase: 'design', open: false }} />,
}
export const ReactUnknownPhase: Story = { render: () => <ReactModal phase="nonexistent" open /> }
export const PortUnknownPhase: Story = {
  render: () => <Island component={PhaseTipModalPairDemo} props={{ phase: 'nonexistent', open: true }} />,
}

import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { AttachFileButton } from '../action-buttons/attach-file-button.ui'
import { AutoAdvanceButton } from '../action-buttons/auto-advance-button.ui'
import { BypassButton } from '../action-buttons/bypass-button.ui'
import { ForkButton } from '../action-buttons/fork-button.ui'
import { InterruptAndSendButton } from '../action-buttons/interrupt-and-send-button'
import { InterruptButton } from '../action-buttons/interrupt-button'
import {
  LegacyAttachFileButton,
  LegacyAutoAdvanceButton,
  LegacyBypassButton,
  LegacyForkButton,
} from './action-buttons.legacy'
import { InterruptButtonsDemo } from './action-buttons.pair.ui'

const meta = { title: 'Ports/ActionButtons', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

export const ReactAutoAdvance: Story = {
  render: () => (
    <div className="flex items-center gap-1 p-4">
      <LegacyAutoAdvanceButton enabled={false} onToggle={noop} nextStepName="plan" />
      <LegacyAutoAdvanceButton enabled onToggle={noop} nextStepName="plan" />
    </div>
  ),
}

export const PortAutoAdvance: Story = {
  render: () => (
    <div className="flex items-center gap-1 p-4">
      <Island component={AutoAdvanceButton} islandKey="off" props={{ enabled: false, nextStepName: 'plan' }} />
      <Island component={AutoAdvanceButton} islandKey="on" props={{ enabled: true, nextStepName: 'plan' }} />
    </div>
  ),
}

export const ReactBypass: Story = {
  render: () => (
    <div className="flex items-center gap-1 p-4">
      <LegacyBypassButton enabled={false} onToggle={noop} />
      <LegacyBypassButton enabled onToggle={noop} />
      <LegacyBypassButton enabled={false} disabled onToggle={noop} />
      <LegacyBypassButton enabled disabled disabledTooltip="Locked" onToggle={noop} />
    </div>
  ),
}

export const PortBypass: Story = {
  render: () => (
    <div className="flex items-center gap-1 p-4">
      <Island component={BypassButton} islandKey="off" props={{ enabled: false }} />
      <Island component={BypassButton} islandKey="on" props={{ enabled: true }} />
      <Island component={BypassButton} islandKey="disabled" props={{ enabled: false, disabled: true }} />
      <Island
        component={BypassButton}
        islandKey="locked"
        props={{ enabled: true, disabled: true, disabledTooltip: 'Locked' }}
      />
    </div>
  ),
}

export const ReactFork: Story = {
  render: () => (
    <div className="flex items-center gap-1 p-4">
      <LegacyForkButton onFork={noop} />
      <LegacyForkButton onFork={noop} disabled />
    </div>
  ),
}

export const PortFork: Story = {
  render: () => (
    <div className="flex items-center gap-1 p-4">
      <Island component={ForkButton} islandKey="enabled" props={{}} />
      <Island component={ForkButton} islandKey="disabled" props={{ disabled: true }} />
    </div>
  ),
}

export const ReactAttach: Story = {
  render: () => (
    <div className="flex items-center gap-1 p-4">
      <LegacyAttachFileButton onFiles={noop} />
      <LegacyAttachFileButton onFiles={noop} disabled />
    </div>
  ),
}

export const PortAttach: Story = {
  render: () => (
    <div className="flex items-center gap-1 p-4">
      <Island component={AttachFileButton} islandKey="enabled" props={{}} />
      <Island component={AttachFileButton} islandKey="disabled" props={{ disabled: true }} />
    </div>
  ),
}

export const ReactInterrupt: Story = {
  render: () => (
    <div className="flex flex-col gap-3 p-4">
      {[false, true].map((isNarrow) => (
        <div key={String(isNarrow)} className="flex items-center gap-3">
          <InterruptButton isNarrow={isNarrow} onInterrupt={noop} />
          <InterruptAndSendButton isNarrow={isNarrow} onInterruptAndSend={noop} />
        </div>
      ))}
      <div className="flex items-center gap-3">
        <InterruptButton isNarrow={false} disabled onInterrupt={noop} />
        <InterruptAndSendButton isNarrow={false} disabled onInterruptAndSend={noop} />
      </div>
    </div>
  ),
}

export const PortInterrupt: Story = {
  render: () => (
    <div className="flex flex-col gap-3 p-4">
      <Island component={InterruptButtonsDemo} islandKey="wide" props={{ isNarrow: false }} />
      <Island component={InterruptButtonsDemo} islandKey="narrow" props={{ isNarrow: true }} />
      <Island component={InterruptButtonsDemo} islandKey="disabled" props={{ isNarrow: false, disabled: true }} />
    </div>
  ),
}

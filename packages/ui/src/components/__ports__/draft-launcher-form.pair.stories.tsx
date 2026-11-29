import type { Meta, StoryObj } from '@storybook/react'
import type { Content } from '@tiptap/core'

import { Island } from '../../effect-ui/Island'
import { DraftLauncherForm } from '../draft-launcher-form'
import { DraftLauncherFormPairDemo } from './draft-launcher-form.pair.ui'

const meta = { title: 'Ports/DraftLauncherForm', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const noop = () => {}

const CONTENT: Content = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Fix the flaky sync test and add a regression case' }] }],
}

const RECENT = ['~/go/src/github.com/humanlayer/humanlayer', '~/wt/syncopate/eng-2523']

const base = {
  title: '',
  workingDir: '',
  content: null as Content | null,
  model: 'sonnet',
  bypassEnabled: false,
  permissionsMode: 'default' as const,
  bypassTimeoutMinutes: null,
}

type Data = Omit<typeof base, 'content'> & {
  content: Content | null
  isSubmitting?: boolean
  submitDisabled?: boolean
  discardable?: boolean
  fileDroppable?: boolean
  pendingUploadCount?: number
  hideWorkingDirectory?: boolean
  describesWorkingDirectory?: boolean
  showUpdateTaskDirCheckbox?: boolean
  updateTaskDir?: boolean
  recentDirectories?: string[]
  fastMode?: boolean
  effort?: string
  agent?: 'claude'
  provider?: 'anthropic'
  effortCapability?: { supported: true; levels: readonly string[] }
  fastModeCapability?: { supported: boolean }
}

const Frame = ({ children }: { children: React.ReactNode }) => <div className="max-w-2xl mx-auto">{children}</div>

const React_ = ({ data, description }: { data: Data; description?: boolean }) => (
  <Frame>
    <DraftLauncherForm
      {...data}
      onTitleChange={noop}
      onWorkingDirChange={noop}
      onContentChange={noop}
      onModelChange={noop}
      onToggleBypass={noop}
      onPermissionModeChange={noop}
      onSubmit={noop}
      onDiscard={data.discardable ? noop : undefined}
      onFileDrop={data.fileDroppable ? noop : undefined}
      onEffortChange={data.effortCapability ? noop : undefined}
      onFastModeChange={data.fastModeCapability ? noop : undefined}
      onAgentChange={data.agent ? noop : undefined}
      workingDirectoryDescription={description ? 'Planned directory from the ticket' : undefined}
    />
  </Frame>
)

const Port_ = ({ data, description }: { data: Data; description?: boolean }) => (
  <Frame>
    <Island
      component={DraftLauncherFormPairDemo}
      props={{
        ...data,
        describesWorkingDirectory: description === true,
        effortChangeable: data.effortCapability !== undefined,
        fastModeChangeable: data.fastModeCapability !== undefined,
        agentChangeable: data.agent !== undefined,
      }}
    />
  </Frame>
)

const empty: Data = { ...base }
const filled: Data = {
  ...base,
  title: 'Fix flaky sync test',
  workingDir: '~/go/src/github.com/humanlayer/humanlayer',
  content: CONTENT,
  recentDirectories: RECENT,
}
const busy: Data = { ...filled, isSubmitting: true, pendingUploadCount: 2, discardable: true, fileDroppable: true }
const options: Data = {
  ...filled,
  discardable: true,
  fileDroppable: true,
  pendingUploadCount: 1,
  showUpdateTaskDirCheckbox: true,
  updateTaskDir: true,
  agent: 'claude',
  provider: 'anthropic',
  effort: 'high',
  effortCapability: { supported: true, levels: ['low', 'medium', 'high'] },
  fastMode: false,
  fastModeCapability: { supported: true },
}
const hidden: Data = { ...filled, hideWorkingDirectory: true, bypassEnabled: true, permissionsMode: 'default' }

export const ReactEmpty: Story = { render: () => <React_ data={empty} /> }
export const PortEmpty: Story = { render: () => <Port_ data={empty} /> }

export const ReactFilledOut: Story = { render: () => <React_ data={filled} description /> }
export const PortFilledOut: Story = { render: () => <Port_ data={filled} description /> }

export const ReactSubmitting: Story = { render: () => <React_ data={busy} /> }
export const PortSubmitting: Story = { render: () => <Port_ data={busy} /> }

export const ReactWithOptions: Story = { render: () => <React_ data={options} /> }
export const PortWithOptions: Story = { render: () => <Port_ data={options} /> }

export const ReactNoWorkingDirectory: Story = { render: () => <React_ data={hidden} /> }
export const PortNoWorkingDirectory: Story = { render: () => <Port_ data={hidden} /> }

import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { OpenableFilename } from '../openable-filename'
import { OpenableFilenamePairDemo } from './openable-filename.pair.ui'

const meta = { title: 'Ports/OpenableFilename', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const PATH = 'packages/ui/src/components/button.tsx'

export const ReactOpenable: Story = {
  render: () => (
    <div className="p-4">
      <OpenableFilename path={PATH} onOpen={() => {}} />
    </div>
  ),
}
export const PortOpenable: Story = {
  render: () => <Island component={OpenableFilenamePairDemo} props={{ path: PATH, openable: true }} />,
}

export const ReactDisplayPath: Story = {
  render: () => (
    <div className="p-4">
      <OpenableFilename path={PATH} displayPath="button.tsx:10-20" shortcutKey="E" className="text-xs" onOpen={() => {}} />
    </div>
  ),
}
export const PortDisplayPath: Story = {
  render: () => (
    <Island
      component={OpenableFilenamePairDemo}
      props={{ path: PATH, displayPath: 'button.tsx:10-20', shortcutKey: 'E', class: 'text-xs', openable: true }}
    />
  ),
}

export const ReactReadOnly: Story = {
  render: () => (
    <div className="p-4">
      <OpenableFilename path={PATH} />
    </div>
  ),
}
export const PortReadOnly: Story = {
  render: () => <Island component={OpenableFilenamePairDemo} props={{ path: PATH, openable: false }} />,
}

import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { DiffViewer } from '../conversation-stream/diff-viewer'
import { DiffViewerDemo } from './diff-viewer.pair.ui'

const meta = { title: 'Ports/DiffViewer', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const oldContent = `export function greet(name: string) {
  return 'Hello ' + name
}
`
const newContent = `export function greet(name: string, punctuation = '!') {
  return \`Hello \${name}\${punctuation}\`
}
`
const snapshot = `// greetings
const unused = 1

${oldContent}
export const tail = true
`

export const ReactUnified: Story = {
  render: () => <DiffViewer oldContent={oldContent} newContent={newContent} mode="unified" fileName="src/greet.ts" />,
}
export const PortUnified: Story = {
  render: () => (
    <Island
      component={DiffViewerDemo}
      props={{ oldContent, newContent, mode: 'unified', fileName: 'src/greet.ts' }}
    />
  ),
}
export const ReactSplit: Story = {
  render: () => <DiffViewer oldContent={oldContent} newContent={newContent} mode="split" fileName="src/greet.ts" />,
}
export const PortSplit: Story = {
  render: () => (
    <Island component={DiffViewerDemo} props={{ oldContent, newContent, mode: 'split', fileName: 'src/greet.ts' }} />
  ),
}
export const ReactFullFile: Story = {
  render: () => (
    <DiffViewer
      oldContent={oldContent}
      newContent={newContent}
      mode="unified"
      fileName="src/greet.ts"
      showFullFile
      fileSnapshot={snapshot}
    />
  ),
}
export const PortFullFile: Story = {
  render: () => (
    <Island
      component={DiffViewerDemo}
      props={{
        oldContent,
        newContent,
        mode: 'unified',
        fileName: 'src/greet.ts',
        showFullFile: true,
        fileSnapshot: snapshot,
      }}
    />
  ),
}

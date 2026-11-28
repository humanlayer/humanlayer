import type { Meta, StoryObj } from '@storybook/react'
import type { ReactNode } from 'react'

import { Island } from '../../effect-ui/Island'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../resizable'
import { ResizablePairDemo } from './resizable.pair.ui'

const meta = { title: 'Ports/Resizable', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

function Content({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <span className="font-semibold">{children}</span>
    </div>
  )
}

function ReactDemo() {
  return (
    <div className="flex flex-col gap-6 p-4">
      <ResizablePanelGroup orientation="horizontal" className="h-40 w-[600px] rounded-lg border">
        <ResizablePanel id="one" defaultSize="30%" minSize="20%">
          <Content>One</Content>
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel id="two" defaultSize="45%">
          <Content>Two</Content>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel id="three" defaultSize="25%" minSize="10%" collapsible collapsedSize={0}>
          <Content>Three</Content>
        </ResizablePanel>
      </ResizablePanelGroup>
      <ResizablePanelGroup orientation="vertical" className="h-64 w-[600px] rounded-lg border">
        <ResizablePanel id="top" defaultSize="40%">
          <Content>Top</Content>
        </ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel id="bottom">
          <Content>Bottom</Content>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}

export const ReactAll: Story = { render: () => <ReactDemo /> }

export const PortAll: Story = { render: () => <Island component={ResizablePairDemo} props={{}} /> }

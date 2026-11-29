import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { MermaidDiagram } from '../mermaid-diagram'
import { MermaidDiagram as MermaidDiagramPort } from '../mermaid-diagram.ui'

const meta = {
  title: 'Ports/MermaidDiagram',
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <div className="w-96 p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const FLOWCHART = `graph TD
    A[Client] --> B[API]
    B --> C[DB]
    C --> B
    B --> A`

const SEQUENCE = `sequenceDiagram
    Client->>API: Request
    API->>DB: Query
    DB-->>API: Result
    API-->>Client: Response`

const BROKEN = `graph TD
    A[Client --> B[`

export const ReactFlowchart: Story = { render: () => <MermaidDiagram code={FLOWCHART} /> }
export const PortFlowchart: Story = {
  render: () => <Island component={MermaidDiagramPort} props={{ code: FLOWCHART }} />,
}

export const ReactSequence: Story = { render: () => <MermaidDiagram code={SEQUENCE} /> }
export const PortSequence: Story = {
  render: () => <Island component={MermaidDiagramPort} props={{ code: SEQUENCE }} />,
}

export const ReactNoFullscreen: Story = {
  render: () => <MermaidDiagram code={FLOWCHART} showFullscreenButton={false} maxWidth="16rem" />,
}
export const PortNoFullscreen: Story = {
  render: () => (
    <Island
      component={MermaidDiagramPort}
      props={{ code: FLOWCHART, showFullscreenButton: false, maxWidth: '16rem' }}
    />
  ),
}

export const ReactError: Story = { render: () => <MermaidDiagram code={BROKEN} /> }
export const PortError: Story = {
  render: () => <Island component={MermaidDiagramPort} props={{ code: BROKEN }} />,
}

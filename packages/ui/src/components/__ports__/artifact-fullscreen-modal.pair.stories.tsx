import type { Meta, StoryObj } from '@storybook/react'
import { useState } from 'react'

import { Island } from '../../effect-ui/Island'
import { ArtifactFullscreenModal } from '../artifact-fullscreen-modal'
import { ARTIFACT_PAIR_HTML, ARTIFACT_PAIR_IMAGE, ArtifactFullscreenModalPairDemo } from './artifact-fullscreen-modal.pair.ui'

const meta = { title: 'Ports/ArtifactFullscreenModal', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const ReactDemo = ({ fileName, url, htmlSandbox }: { fileName: string; url: string; htmlSandbox?: string }) => {
  const [open, setOpen] = useState(true)
  return (
    <ArtifactFullscreenModal open={open} onOpenChange={setOpen} fileName={fileName} url={url} htmlSandbox={htmlSandbox} />
  )
}

export const ReactImage: Story = { render: () => <ReactDemo fileName="preview.png" url={ARTIFACT_PAIR_IMAGE} /> }
export const PortImage: Story = {
  render: () => (
    <Island component={ArtifactFullscreenModalPairDemo} props={{ fileName: 'preview.png', url: ARTIFACT_PAIR_IMAGE }} />
  ),
}
export const ReactHtml: Story = {
  render: () => <ReactDemo fileName="page.html" url={ARTIFACT_PAIR_HTML} htmlSandbox="allow-scripts" />,
}
export const PortHtml: Story = {
  render: () => (
    <Island
      component={ArtifactFullscreenModalPairDemo}
      props={{ fileName: 'page.html', url: ARTIFACT_PAIR_HTML, htmlSandbox: 'allow-scripts' }}
    />
  ),
}

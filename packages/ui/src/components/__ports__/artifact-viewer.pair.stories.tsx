import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { ArtifactViewer, ArtifactViewerTabs, ContentCopyButton } from '../artifact-viewer'
import { designDiscussionMarkdown } from '../artifact-viewer/mock-data'
import {
  ArtifactViewerPairDemo,
  ArtifactViewerTabsPairDemo,
  ContentCopyPairDemo,
} from './artifact-viewer.pair.ui'

const meta = { title: 'Ports/ArtifactViewer', parameters: { layout: 'fullscreen' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="w-[760px] bg-background p-6 text-foreground">{children}</div>
)

const markdown = '# Notes\n\nA paragraph with `code`.\n\n- one\n- two\n\n```ts\nconst answer = 42\n```\n'
const json = JSON.stringify({ task: 'artifact-viewer', enabled: true, limits: { nodes: 50000 } }, null, 2)
const jsonl = '{"event":"created","id":1}\ninvalid record\n\n{"event":"finished","id":1}\n'
const code = `function greet(name: string): string {\n  return \`Hello, \${name}!\`\n}\n`
const image =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='320' height='160'><rect width='320' height='160' fill='%23336699'/></svg>"
const html = '<html><body style="font-family: sans-serif"><h1>Hello</h1></body></html>'

export const ReactRenderedMarkdown: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer content={markdown} fileName="notes.md" />
    </Frame>
  ),
}
export const PortRenderedMarkdown: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerPairDemo} props={{ content: markdown, fileName: 'notes.md' }} />
    </Frame>
  ),
}

export const ReactRawMarkdown: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer content={markdown} fileName="notes.md" defaultView="raw" />
    </Frame>
  ),
}
export const PortRawMarkdown: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerPairDemo} props={{ content: markdown, fileName: 'notes.md', defaultView: 'raw' }} />
    </Frame>
  ),
}

export const ReactRenderedLongDocument: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer content={designDiscussionMarkdown} fileName="03-design-discussion.md" />
    </Frame>
  ),
}
export const PortRenderedLongDocument: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerPairDemo} props={{ content: designDiscussionMarkdown, fileName: '03-design-discussion.md' }} />
    </Frame>
  ),
}

export const ReactNonMarkdownFile: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer content={code} fileName="hello.ts" />
    </Frame>
  ),
}
export const PortNonMarkdownFile: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerPairDemo} props={{ content: code, fileName: 'hello.ts' }} />
    </Frame>
  ),
}

export const ReactRenderedJson: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer content={json} fileName="config.json" />
    </Frame>
  ),
}
export const PortRenderedJson: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerPairDemo} props={{ content: json, fileName: 'config.json' }} />
    </Frame>
  ),
}

export const ReactJsonlFallback: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer content={jsonl} fileName="events.jsonl" />
    </Frame>
  ),
}
export const PortJsonlFallback: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerPairDemo} props={{ content: jsonl, fileName: 'events.jsonl' }} />
    </Frame>
  ),
}

export const ReactChrome: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer
        content={code}
        fileName="hello.ts"
        showResizeHotkeys
        onExpand={() => {}}
        onCollapse={() => {}}
        onClose={() => {}}
        onFullscreen={() => {}}
        onSearchToggleRequest={() => {}}
        showDownloadButton
        stickyHeader
      />
    </Frame>
  ),
}
export const PortChrome: Story = {
  render: () => (
    <Frame>
      <Island
        component={ArtifactViewerPairDemo}
        props={{ content: code, fileName: 'hello.ts', chrome: true, showResizeHotkeys: true, showDownloadButton: true }}
      />
    </Frame>
  ),
}

export const ReactFullscreenNoHints: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer
        content={code}
        fileName="hello.ts"
        isFullscreen
        showHotkeyHints={false}
        noBorder
        onExpand={() => {}}
        onCollapse={() => {}}
        onClose={() => {}}
        onFullscreen={() => {}}
        onSearchToggleRequest={() => {}}
      />
    </Frame>
  ),
}
export const PortFullscreenNoHints: Story = {
  render: () => (
    <Frame>
      <Island
        component={ArtifactViewerPairDemo}
        props={{ content: code, fileName: 'hello.ts', isFullscreen: true, showHotkeyHints: false, noBorder: true, chrome: true }}
      />
    </Frame>
  ),
}

export const ReactHiddenHeader: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer content={markdown} fileName="notes.md" hideHeader />
    </Frame>
  ),
}
export const PortHiddenHeader: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerPairDemo} props={{ content: markdown, fileName: 'notes.md', hideHeader: true }} />
    </Frame>
  ),
}

export const ReactImage: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer content="" fileName="diagram.png" imageUrl={image} storageType="s3" />
    </Frame>
  ),
}
export const PortImage: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerPairDemo} props={{ content: '', fileName: 'diagram.png', imageUrl: image, storageType: 's3' }} />
    </Frame>
  ),
}

export const ReactHtmlFrame: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer content={html} fileName="page.html" htmlSrcDoc={html} />
    </Frame>
  ),
}
export const PortHtmlFrame: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerPairDemo} props={{ content: html, fileName: 'page.html', htmlSrcDoc: html }} />
    </Frame>
  ),
}

export const ReactUnsupportedS3: Story = {
  render: () => (
    <Frame>
      <ArtifactViewer content="" fileName="archive.zip" storageType="s3" />
    </Frame>
  ),
}
export const PortUnsupportedS3: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerPairDemo} props={{ content: '', fileName: 'archive.zip', storageType: 's3' }} />
    </Frame>
  ),
}

export const ReactTabsBoxed: Story = {
  render: () => (
    <Frame>
      <div className="flex h-9 items-center">
        <ArtifactViewerTabs value="rendered" onValueChange={() => {}} fileName="notes.md" />
      </div>
    </Frame>
  ),
}
export const PortTabsBoxed: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerTabsPairDemo} props={{ fileName: 'notes.md' }} />
    </Frame>
  ),
}

export const ReactTabsUnderlineDefaultSize: Story = {
  render: () => (
    <Frame>
      <div className="flex h-9 items-center">
        <ArtifactViewerTabs value="rendered" onValueChange={() => {}} fileName="notes.md" variant="underline" size="default" />
      </div>
    </Frame>
  ),
}
export const PortTabsUnderlineDefaultSize: Story = {
  render: () => (
    <Frame>
      <Island component={ArtifactViewerTabsPairDemo} props={{ fileName: 'notes.md', variant: 'underline', size: 'default' }} />
    </Frame>
  ),
}

export const ReactCopyButton: Story = {
  render: () => (
    <Frame>
      <div className="flex items-center gap-2 pl-24">
        <ContentCopyButton content="copied text" />
      </div>
    </Frame>
  ),
}
export const PortCopyButton: Story = {
  render: () => (
    <Frame>
      <Island component={ContentCopyPairDemo} props={{ shared: false }} />
    </Frame>
  ),
}

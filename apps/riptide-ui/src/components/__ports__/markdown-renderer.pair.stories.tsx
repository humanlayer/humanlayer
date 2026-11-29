import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import { MarkdownRenderer } from '../MarkdownRenderer'
import { MarkdownRenderer as MarkdownRendererUi } from '../MarkdownRenderer.ui'

const meta = { title: 'Ports/MarkdownRenderer', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="max-w-3xl rounded border border-border bg-background p-6 text-sm">{children}</div>
)

interface Variant {
	readonly content: string
	readonly preserveSingleLineBreaks?: boolean
	readonly preserveXmlTags?: boolean
	readonly streaming?: boolean
}

const react = (variant: Variant): Story => ({
	render: () => (
		<Frame>
			<MarkdownRenderer {...variant} />
		</Frame>
	),
})

const port = (variant: Variant): Story => ({
	render: () => (
		<Frame>
			<Island component={MarkdownRendererUi} props={{ ...variant, sessionTaskId: null }} />
		</Frame>
	),
})

const RICH = `# Heading

A paragraph with **bold**, *italic*, \`inline code\` and a [link](https://example.com "Title").

- Bullet one
- Bullet two

| Name | Value |
| ---- | :---: |
| alpha | 1 |

\`\`\`ts
const answer: number = 42
\`\`\``

const STREAMING = `Some text with **unfinished bold and \`unfinished code`

export const ReactRich = react({ content: RICH })
export const PortRich = port({ content: RICH })

export const ReactBreaks = react({ content: 'First line\nsecond line\n\nA new paragraph.', preserveSingleLineBreaks: true })
export const PortBreaks = port({ content: 'First line\nsecond line\n\nA new paragraph.', preserveSingleLineBreaks: true })

export const ReactStreaming = react({ content: STREAMING, streaming: true })
export const PortStreaming = port({ content: STREAMING, streaming: true })

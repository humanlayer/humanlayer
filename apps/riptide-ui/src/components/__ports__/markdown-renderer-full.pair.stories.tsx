import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ReactNode } from 'react'

import MarkdownRendererFull from '../MarkdownRendererFull'
import { MarkdownRendererFull as MarkdownRendererFullUi } from '../MarkdownRendererFull.ui'

const meta = { title: 'Ports/MarkdownRendererFull', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const Frame = ({ children }: { children: ReactNode }) => (
	<div className="max-w-3xl rounded border border-border bg-background p-6">{children}</div>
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
			<MarkdownRendererFull {...variant} />
		</Frame>
	),
})

const port = (variant: Variant): Story => ({
	render: () => (
		<Frame>
			<Island component={MarkdownRendererFullUi} props={{ ...variant, sessionTaskId: null }} />
		</Frame>
	),
})

const RICH = `# Heading one

## Heading two

### Heading three

A paragraph with **bold**, *italic*, ~~strike~~, \`inline code\`, and a [link](https://example.com "Title"). Bare link: https://example.org/path.

> A blockquote with *emphasis*.
> It spans two lines.

- Bullet one
- Bullet two
  - Nested bullet
  - Another nested bullet
- Bullet three

1. First
2. Second
3. Third

- [x] Done task
- [ ] Open task

| Name | Value |
| ---- | :---: |
| alpha | 1 |
| beta | 2 |

---

\`\`\`ts
const answer: number = 42
console.log(answer)
\`\`\`

A [blocked link](javascript:alert(1)) and a ![blocked image](data:image/png;base64,iVBORw0KGgo=) in one line.`

const LOOSE_LIST = `1. First item

   Continued paragraph of the first item.

2. Second item

   - Nested under the second
   - Another nested

3. Third item`

const MATH = `Quick one, and a good instinct to ask - the tilde is everywhere in this notation.

## The \`\\sim\` means "sampled from" / "distributed according to"

$$
\\tau \\sim \\pi_\\theta
$$

The same idea works inline: $$X \\sim \\mathrm{Normal}(0,1)$$ reads "X is distributed as a standard normal." Unicode math like τ, π, θ, ∼, 𝔼, and ∫ should remain ordinary prose.

\`\`\`math
\\int P(\\tau|\\theta) R(\\tau) \\, d\\tau
\`\`\`

Existing fenced code should still render as code:

\`\`\`ts
const rollout = sample(policy)
\`\`\``

const XML = `<comment id="comment-123">
Please preserve this review feedback.
</comment>

Assistant reply with **Markdown** still rendered.`

const RAW_HTML = `Before<br>after a break, with <sup>sup</sup> and <sub>sub</sub> and <kbd>Ctrl</kbd>.

<details>
<summary>Details summary</summary>

Body with **bold** text.

</details>

<unknown-tag>Unknown tags keep their text.</unknown-tag>`

const BREAKS = `First line
second line
third line

A new paragraph.`

const FOOTNOTE = `A claim with a footnote[^1] and another[^note].

[^1]: The first footnote.
[^note]: The second footnote.`

const STREAMING = `Some text with **unfinished bold and \`unfinished code`

export const ReactRich = react({ content: RICH })
export const PortRich = port({ content: RICH })

export const ReactLooseList = react({ content: LOOSE_LIST })
export const PortLooseList = port({ content: LOOSE_LIST })

export const ReactMath = react({ content: MATH })
export const PortMath = port({ content: MATH })

export const ReactXmlTags = react({ content: XML, preserveSingleLineBreaks: true, preserveXmlTags: true })
export const PortXmlTags = port({ content: XML, preserveSingleLineBreaks: true, preserveXmlTags: true })

export const ReactRawHtml = react({ content: RAW_HTML })
export const PortRawHtml = port({ content: RAW_HTML })

export const ReactBreaks = react({ content: BREAKS, preserveSingleLineBreaks: true })
export const PortBreaks = port({ content: BREAKS, preserveSingleLineBreaks: true })

export const ReactFootnote = react({ content: FOOTNOTE })
export const PortFootnote = port({ content: FOOTNOTE })

export const ReactStreaming = react({ content: STREAMING, streaming: true })
export const PortStreaming = port({ content: STREAMING, streaming: true })

import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { mockUsers } from '../__stories__/comment-fixtures'
import { MarkdownRenderer } from '../markdown-renderer'
import { MarkdownRendererPairDemo } from './markdown-renderer.pair.ui'

const meta = { title: 'Ports/MarkdownRenderer', parameters: { layout: 'padded' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const sampleMarkdown = `# Heading 1
This is a paragraph under heading 1.

## Heading 2
This is a paragraph under heading 2.

### Heading 3
This is a paragraph under heading 3.

#### Heading 4
This is a paragraph under heading 4.

##### Heading 5
This is a paragraph under heading 5.

###### Heading 6
This is a paragraph under heading 6.

## Code Examples

Here's some inline code: \`const foo = "bar"\`

### JavaScript Code Block
\`\`\`javascript
function greet(name) {
  console.log(\`Hello, \${name}!\`);
  return true;
}

greet("World");
\`\`\`

### TypeScript Code Block
\`\`\`typescript
interface User {
  id: string;
  name: string;
  email: string;
}

const getUser = async (id: string): Promise<User> => {
  const response = await fetch(\`/api/users/\${id}\`);
  return response.json();
};
\`\`\`

### Python Code Block
\`\`\`python
def fibonacci(n):
    if n <= 1:
        return n
    return fibonacci(n-1) + fibonacci(n-2)

print(fibonacci(10))
\`\`\`

## Lists

### Unordered List
- First item
- Second item
  - Nested item 1
  - Nested item 2
- Third item

### Ordered List
1. First step
2. Second step
   1. Sub-step A
   2. Sub-step B
3. Third step

## Text Formatting

This is **bold text** and this is *italic text*.

This is a [link to Google](https://google.com).

> This is a blockquote. It should be styled differently from regular text.

---

## Table

| Column 1 | Column 2 | Column 3 |
|----------|----------|----------|
| Data 1   | Data 2   | Data 3   |
| Data 4   | Data 5   | Data 6   |
`

const simpleMarkdown = `# Introduction

This is the first paragraph on line 3.

## Section Two

This paragraph is on line 7.

### Subsection

Another paragraph here.`

const longParagraphMarkdown = `# Introduction

This is the first paragraph. It only occupies a single line in source, but the rendered output may wrap across multiple visual lines depending on the viewport width. Comments on this paragraph use a subtle left-border indicator instead of highlighting the entire block.

## Details

This is a short paragraph on line 6.

This is another paragraph starting on line 8 that spans multiple source lines to demonstrate that comments on any line within the paragraph range are detected correctly and shown with the subtle indicator.

### Code Section

\`\`\`typescript
const x = 1
const y = 2
const z = x + y
\`\`\`
`

const mermaidMarkdown = `# Architecture Overview

\`\`\`mermaid
graph TD
    A[Browser] -->|HTTP Request| B[API Gateway]
    B --> C{Auth Check}
    C -->|Valid| D[Application Server]
    C -->|Invalid| E[401 Unauthorized]
\`\`\`

## Summary

The system uses a standard request/response pattern with JWT-based auth.`

const frontmatterMarkdown = `---
title: Plan for the migration
status: draft
tags: [ui, migration]
owner:
  name: Anna
---
# Body

Text after the frontmatter, with a [link](https://example.com).`

const breaksMarkdown = `First line
second line of the same paragraph
third line

- item one
continued
- item **two**

Closing paragraph with \`code\` and ~~strike~~.`

interface Case {
  content: string
  variant?: 'terminal' | 'pretty'
  preserveSingleLineBreaks?: boolean
  commentedLines?: Map<number, Array<{ userId: string; displayName?: string; avatarUrl?: string }>>
  onLineClick?: () => void
}

// The demo takes `lineClickable` where React takes `onLineClick`.
const portProps = ({ onLineClick, ...rest }: Case) => ({ ...rest, lineClickable: onLineClick !== undefined })

const cases = {
  Default: { content: sampleMarkdown },
  Pretty: { content: sampleMarkdown, variant: 'pretty' },
  SimpleText: { content: 'This is a simple paragraph with **bold** and *italic* text.' },
  CodeOnly: { content: '```typescript\nconst config = {\n  theme: "dark",\n  features: { markdown: true },\n}\n```' },
  PreservedBreaks: { content: breaksMarkdown, preserveSingleLineBreaks: true },
  Mermaid: { content: mermaidMarkdown },
  Frontmatter: { content: frontmatterMarkdown },
  CommentedHeadings: {
    content: simpleMarkdown,
    onLineClick: () => {},
    commentedLines: new Map([
      [1, [mockUsers.user1]],
      [6, [mockUsers.user1, mockUsers.user2]],
    ]),
  },
  CommentedParagraphs: {
    content: simpleMarkdown,
    onLineClick: () => {},
    commentedLines: new Map([
      [3, [mockUsers.user1]],
      [7, [mockUsers.user2, mockUsers.user3]],
    ]),
  },
  ParagraphVsHeading: {
    content: longParagraphMarkdown,
    onLineClick: () => {},
    commentedLines: new Map([
      [1, [mockUsers.user1]],
      [3, [mockUsers.user2]],
      [6, [mockUsers.user1]],
    ]),
  },
  CommentedMixed: {
    content: sampleMarkdown,
    onLineClick: () => {},
    commentedLines: new Map([
      [1, [mockUsers.user1]],
      [5, [mockUsers.user2]],
      [9, [mockUsers.user1, mockUsers.user2, mockUsers.user3]],
      [24, [mockUsers.user2]],
      [41, [mockUsers.user1, mockUsers.user3]],
      [42, [mockUsers.user1, mockUsers.user3]],
    ]),
  },
} satisfies Record<string, Case>

export const ReactDefault: Story = { render: () => <MarkdownRenderer {...cases.Default} /> }
export const PortDefault: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.Default)} />,
}
export const ReactPretty: Story = { render: () => <MarkdownRenderer {...cases.Pretty} /> }
export const PortPretty: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.Pretty)} />,
}
export const ReactSimpleText: Story = { render: () => <MarkdownRenderer {...cases.SimpleText} /> }
export const PortSimpleText: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.SimpleText)} />,
}
export const ReactCodeOnly: Story = { render: () => <MarkdownRenderer {...cases.CodeOnly} /> }
export const PortCodeOnly: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.CodeOnly)} />,
}
export const ReactPreservedBreaks: Story = { render: () => <MarkdownRenderer {...cases.PreservedBreaks} /> }
export const PortPreservedBreaks: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.PreservedBreaks)} />,
}
export const ReactMermaid: Story = { render: () => <MarkdownRenderer {...cases.Mermaid} /> }
export const PortMermaid: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.Mermaid)} />,
}
export const ReactFrontmatter: Story = { render: () => <MarkdownRenderer {...cases.Frontmatter} /> }
export const PortFrontmatter: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.Frontmatter)} />,
}
export const ReactCommentedHeadings: Story = { render: () => <MarkdownRenderer {...cases.CommentedHeadings} /> }
export const PortCommentedHeadings: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.CommentedHeadings)} />,
}
export const ReactCommentedParagraphs: Story = { render: () => <MarkdownRenderer {...cases.CommentedParagraphs} /> }
export const PortCommentedParagraphs: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.CommentedParagraphs)} />,
}
export const ReactParagraphVsHeading: Story = { render: () => <MarkdownRenderer {...cases.ParagraphVsHeading} /> }
export const PortParagraphVsHeading: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.ParagraphVsHeading)} />,
}
export const ReactCommentedMixed: Story = { render: () => <MarkdownRenderer {...cases.CommentedMixed} /> }
export const PortCommentedMixed: Story = {
  render: () => <Island component={MarkdownRendererPairDemo} props={portProps(cases.CommentedMixed)} />,
}

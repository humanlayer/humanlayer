import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import type { CommentData } from '../../markdown-viewer/MarkdownViewer'
import { MarkdownViewer } from '../../markdown-viewer/MarkdownViewer.ui'

export const MARKDOWN_SAMPLE = `---
title: Design notes
status: draft
tags: [research, ui]
---

# Heading 1
This is a paragraph under heading 1 with **bold**, *italic* and \`inline code\`.

## Heading 2
This is a paragraph under heading 2.

\`\`\`typescript
interface User {
  id: string
  name: string
}

const getUser = async (id: string): Promise<User> => {
  const response = await fetch(\`/api/users/\${id}\`)
  return response.json()
}
\`\`\`

- [x] Done task
- [ ] Open task
- A plain item with a [link](https://example.com)

> A blockquote.

| Column 1 | Column 2 |
|----------|----------|
| Data 1   | Data 2   |
`

export const MARKDOWN_COMMENTS: CommentData[] = [
  {
    commentId: 'pair-1',
    authorName: 'Kyle S',
    authorAvatarUrl: '',
    color: '#fbbf24',
    commentedUponBlockText: 'This is a paragraph under heading 2.',
    previousBlockText: 'Heading 2',
    nextBlockText: 'interface User {\n  id: string\n  name: string\n}\n\nconst getUser = async (id: string): Promise<User> => {\n  const response = await fetch(`/api/users/${id}`)\n  return response.json()\n}',
    participants: [
      { name: 'Kyle S', avatarUrl: '' },
      { name: 'Evil Rabbit', avatarUrl: '' },
    ],
  },
]

export const MarkdownViewerPairDemo = Html.component({
  name: 'MarkdownViewerPairDemo',
  props: Schema.Struct({
    comments: Schema.optional(opaque<CommentData[]>()),
    hideCommentGutter: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('w-[720px] p-4').children(
      MarkdownViewer(h, {
        key: 'viewer',
        props: {
          content: MARKDOWN_SAMPLE,
          comments: h.props.comments,
          hideCommentGutter: h.props.hideCommentGutter,
        },
      }),
    ),
})

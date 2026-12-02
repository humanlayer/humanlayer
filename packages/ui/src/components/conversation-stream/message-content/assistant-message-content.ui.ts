import type { Html } from '@effect/ui/html'

import { MarkdownRenderer } from '../../markdown-renderer.ui'

export interface AssistantMessageContentProps {
  content: string
  isThinking?: boolean
}

// `AssistantMessageContent(h, { content, isThinking, key? })`. `key` names the markdown child when a view draws several.
export const AssistantMessageContent = <Msg>(h: Html.H<Msg>, input: AssistantMessageContentProps & { readonly key?: string | undefined }) => {
  const { content, isThinking } = input
  // Strip thinking tags if present
  let displayContent = content
  if (content.startsWith('<thinking>')) {
    const endTag = content.indexOf('</thinking>')
    if (endTag !== -1) {
      displayContent = content.slice(endTag + 11).trim()
    }
  }

  return h.div
    .class(
      `text-sm [&_p]:mb-0 [&_ul]:mb-2 [&_ol]:mb-2 [&_pre]:mb-2 ${isThinking ? 'text-muted-foreground italic' : ''}`,
    )
    .children(MarkdownRenderer(h, { key: input.key, props: { content: displayContent, preserveSingleLineBreaks: true } }))
}

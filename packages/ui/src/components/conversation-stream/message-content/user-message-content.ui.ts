import type { Html } from '@effect/ui/html'

import { MarkdownRenderer } from '../../markdown-renderer.ui'
import type { UserMessageContentProps } from './user-message-content'

// `UserMessageContent(h, { content })`.
export const UserMessageContent = <Msg>(h: Html.H<Msg>, input: UserMessageContentProps) =>
  h.div
    .class('text-sm whitespace-pre-wrap break-words')
    .children(MarkdownRenderer(h, { props: { content: input.content, preserveSingleLineBreaks: true } }))

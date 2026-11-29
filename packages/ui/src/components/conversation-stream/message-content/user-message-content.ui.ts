import type { Html } from '@effect/ui/html'

import { MarkdownRenderer } from '../../markdown-renderer.ui'
import type { UserMessageContentProps } from './user-message-content'

// `UserMessageContent(h, { content, key? })`. `key` names the markdown child when a view draws several.
export const UserMessageContent = <Msg>(h: Html.H<Msg>, input: UserMessageContentProps & { readonly key?: string | undefined }) =>
  h.div
    .class('text-sm whitespace-pre-wrap break-words')
    .children(MarkdownRenderer(h, { key: input.key, props: { content: input.content, preserveSingleLineBreaks: true } }))

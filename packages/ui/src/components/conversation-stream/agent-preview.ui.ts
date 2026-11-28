import type { Html } from '@effect/ui/html'
import { type IconNode, Bot, FilePenLine, FileText, Search, Terminal, User, Wrench } from 'lucide'

import { Icon } from '../../effect-ui/icon'
import type { ConversationEvent } from './types'
import { truncateText } from './utils/formatters'

export interface AgentPreviewInput {
  readonly latestEvent: ConversationEvent
  readonly toolCallCount: number
}

interface PreviewIcon {
  readonly name: string
  readonly node: IconNode
}

interface ToolInput {
  readonly file_path?: string
  readonly command?: string
  readonly subagent_type?: string
  readonly description?: string
  readonly pattern?: string
}

interface Preview {
  readonly icon: PreviewIcon | null
  readonly text: string
}

const parseToolInput = (json: string | undefined): ToolInput | null => {
  try {
    // SAFETY: tool input is the JSON object the agent sent; every field is read with a fallback.
    const parsed = JSON.parse(json || '{}') as ToolInput | null
    // React read a field of `null` inside its try, which kept the default preview.
    return parsed

  } catch {
    return null
  }
}

const toolPreview = (event: ConversationEvent, toolName: string): Preview => {
  // Normalize tool name for case-insensitive, underscore-insensitive matching
  const normalizedToolName = toolName.toLowerCase().replace(/_/g, '')
  const input = parseToolInput(event.toolInputJson)
  const fallback: Preview = { icon: { name: 'Wrench', node: Wrench }, text: toolName }
  if (input === null) {
    return fallback
  }

  switch (normalizedToolName) {
    case 'write':
      return { icon: { name: 'FilePenLine', node: FilePenLine }, text: `Write to ${input.file_path || 'file'}` }
    case 'read':
      return { icon: { name: 'FileText', node: FileText }, text: `Read ${input.file_path || 'file'}` }
    case 'bash':
      return { icon: { name: 'Terminal', node: Terminal }, text: `$ ${truncateText(input.command || '', 50)}` }
    case 'task':
    case 'agent':
      return {
        icon: fallback.icon,
        text: truncateText(`${input.subagent_type || 'Agent'}: ${input.description || ''}`, 80),
      }
    case 'grep':
    case 'glob':
      return {
        icon: { name: 'Search', node: Search },
        text: `${toolName}: ${truncateText(input.pattern || '', 40)}`,
      }
    default:
      return fallback
  }
}

const eventPreview = (event: ConversationEvent): Preview => {
  if (event.toolName) {
    return toolPreview(event, event.toolName)
  }
  if (event.role === 'assistant' && event.content) {
    return { icon: { name: 'Bot', node: Bot }, text: truncateText(event.content, 100) }
  }
  if (event.role === 'user' && event.content) {
    return { icon: { name: 'User', node: User }, text: truncateText(event.content, 100) }
  }
  return { icon: null, text: '' }
}

export const AgentPreview = <Msg>(h: Html.H<Msg>, input: AgentPreviewInput) => {
  const preview = eventPreview(input.latestEvent)
  const extraToolCalls = input.toolCallCount - 1

  return h.div.class('mt-1 space-y-1').children(
    h.div
      .class('flex items-center gap-2 text-sm text-muted-foreground')
      .children(
        preview.icon !== null &&
          h.span.children(Icon(h, preview.icon.name, preview.icon.node, { class: 'w-3 h-3' })),
        h.span.class('truncate').children(preview.text),
      ),
    input.toolCallCount > 1 &&
      h.div
        .class('text-sm text-muted-foreground')
        .children('+ ', String(extraToolCalls), ' more tool ', extraToolCalls === 1 ? 'call' : 'calls'),
  )
}

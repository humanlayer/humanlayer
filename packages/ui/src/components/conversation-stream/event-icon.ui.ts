import type { Html } from '@effect/ui/html'
import {
  Bot,
  Brain,
  Circle,
  FilePen,
  FileText,
  Folder,
  Globe,
  HatGlasses,
  ListChecks,
  ListTodo,
  Search,
  Terminal,
  TextAlignJustify,
  User,
  Wrench,
  type IconNode,
} from 'lucide'

import { Icon } from '../../effect-ui/icon'
import type { ConversationEventType, ConversationRole } from './types'

export type IconSize = 'sm' | 'md' | 'lg'

export interface EventIconProps {
  type: ConversationEventType
  role?: ConversationRole
  toolName?: string
  isCompleted?: boolean
  isThinking?: boolean
  isNamedSubagent?: boolean
  size?: IconSize
  skillColor?: string
}

const SIZE_CLASSES = {
  sm: 'w-3 h-3',
  md: 'w-4 h-4',
  lg: 'w-5 h-5',
} satisfies Record<IconSize, string>

// The name is the canonical lucide-react export, which sets the `lucide-<name>` class.
type NamedIcon = readonly [name: string, node: IconNode]

const circle: NamedIcon = ['Circle', Circle]
const brain: NamedIcon = ['Brain', Brain]
const user: NamedIcon = ['User', User]
const bot: NamedIcon = ['Bot', Bot]
const terminal: NamedIcon = ['Terminal', Terminal]
const alignJustify: NamedIcon = ['TextAlignJustify', TextAlignJustify]
const fileText: NamedIcon = ['FileText', FileText]
const fileEdit: NamedIcon = ['FilePen', FilePen]
const search: NamedIcon = ['Search', Search]
const folder: NamedIcon = ['Folder', Folder]
const globe: NamedIcon = ['Globe', Globe]
const hatGlasses: NamedIcon = ['HatGlasses', HatGlasses]
const wrench: NamedIcon = ['Wrench', Wrench]
const listChecks: NamedIcon = ['ListChecks', ListChecks]
const listTodo: NamedIcon = ['ListTodo', ListTodo]

const toolIcon = (toolName: string | undefined, isNamedSubagent: boolean): NamedIcon => {
  // Case-insensitive, underscore-insensitive: Claude Code uses PascalCase, CodeLayer lowercase/snake_case.
  const normalizedToolName = toolName?.toLowerCase().replace(/_/g, '')
  switch (normalizedToolName) {
    case 'bash':
    case 'bashoutput':
      return terminal
    case 'skill':
      return alignJustify
    case 'read':
      return fileText
    case 'write':
    case 'edit':
    case 'multiedit':
    case 'notebookedit':
      return fileEdit
    case 'grep':
    case 'glob':
      return search
    case 'ls':
    case 'list':
      return folder
    case 'websearch':
    case 'webfetch':
      return globe
    case 'task':
    case 'agent':
      return isNamedSubagent ? hatGlasses : wrench
    case 'exitplanmode':
      return listChecks
    case 'todowrite':
      return listTodo
    case 'notebookread':
      return fileText
    default:
      return toolName?.startsWith('mcp__') ? globe : wrench
  }
}

const toolClassName = (
  sizeClass: string,
  isCompleted: boolean,
  skillColor: string | undefined,
): string => {
  // will-change keeps the infinite pulse on its own compositor layer (WKWebView).
  if (skillColor) {
    return !isCompleted ? `${sizeClass} animate-pulse will-change-[opacity]` : sizeClass
  }
  if (!isCompleted) {
    return `${sizeClass} text-[var(--terminal-warning)] animate-pulse will-change-[opacity]`
  }
  return `${sizeClass} text-[var(--terminal-accent)]`
}

const assistantMessageIcon = (
  sizeClass: string,
  isThinking: boolean,
): { icon: NamedIcon; className: string } =>
  isThinking
    ? { icon: brain, className: `${sizeClass} text-muted-foreground` }
    : { icon: bot, className: `${sizeClass} text-[var(--terminal-accent)]` }

const resolve = (
  input: EventIconProps,
  sizeClass: string,
): { icon: NamedIcon; className: string } => {
  const { type, role, toolName, isCompleted = true, isThinking = false, isNamedSubagent = false, skillColor } = input
  if (type === 'thinking') {
    return { icon: brain, className: `${sizeClass} text-muted-foreground` }
  }
  if (type === 'message') {
    if (role === 'user') {
      return { icon: user, className: `${sizeClass} text-[var(--terminal-accent)]` }
    }
    if (role === 'assistant') {
      return assistantMessageIcon(sizeClass, isThinking)
    }
  }
  if (type === 'tool_call') {
    return { icon: toolIcon(toolName, isNamedSubagent), className: toolClassName(sizeClass, isCompleted, skillColor) }
  }
  return { icon: circle, className: sizeClass }
}

export const EventIcon = <Msg>(h: Html.H<Msg>, input: EventIconProps) => {
  const { icon, className } = resolve(input, SIZE_CLASSES[input.size ?? 'md'])
  const svg = Icon(h, icon[0], icon[1], { class: className })
  return input.skillColor ? svg.style({ color: input.skillColor }) : svg
}

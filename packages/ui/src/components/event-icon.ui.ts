import type { Html } from '@effect/ui/html'
import {
  Bot,
  Brain,
  FilePenLine,
  FileText,
  Globe,
  HatGlasses,
  List,
  ListChecks,
  ListTodo,
  Minimize2,
  Search,
  TextAlignJustify,
  Terminal,
  User,
  Wrench,
  type IconNode,
} from 'lucide'

import { Icon } from '../effect-ui/icon'
import { cn } from '../lib/utils'
import { normalizeToolName } from '../lib/tool-names'

export type EventType = 'message' | 'tool_call' | 'tool_result' | 'system'
export type EventRole = 'user' | 'assistant' | 'system'
export type IconSize = 'sm' | 'md' | 'lg'

export interface EventIconProps {
  eventType: EventType
  role?: EventRole
  toolName?: string
  isCompleted?: boolean
  isThinking?: boolean
  isNamedSubagent?: boolean
  size?: IconSize
  className?: string
}

export interface EventIconInput extends Omit<EventIconProps, 'className'> {
  readonly class?: string | undefined
}

const iconSizeClasses = {
  sm: 'w-3 h-3',
  md: 'w-3.5 h-3.5',
  lg: 'w-4 h-4',
} satisfies Record<IconSize, string>

// The name is what sets the `lucide-<name>` class: the canonical lucide-react one, with a dash before a digit.
type NamedIcon = readonly [name: string, node: IconNode]

const wrench: NamedIcon = ['Wrench', Wrench]
const globe: NamedIcon = ['Globe', Globe]
const filePenLine: NamedIcon = ['FilePenLine', FilePenLine]
const fileText: NamedIcon = ['FileText', FileText]
const list: NamedIcon = ['List', List]
const search: NamedIcon = ['Search', Search]

const toolIcons = new Map<string, NamedIcon>([
  ['edit', filePenLine],
  ['multiedit', filePenLine],
  ['read', fileText],
  ['write', filePenLine],
  ['applypatch', filePenLine],
  ['bash', ['Terminal', Terminal]],
  ['ls', list],
  ['list', list],
  ['glob', search],
  ['grep', search],
  ['todowrite', ['ListTodo', ListTodo]],
  ['websearch', globe],
  ['webfetch', globe],
  ['exitplanmode', ['ListChecks', ListChecks]],
  ['notebookread', fileText],
  ['notebookedit', fileText],
  ['skill', ['TextAlignJustify', TextAlignJustify]],
])

const agentToolNames = new Set(['task', 'agent', 'subagent', 'functionsagent'])

const toolCallIcon = (normalizedToolName: string, isNamedSubagent: boolean | undefined): NamedIcon => {
  if (normalizedToolName.startsWith('mcp')) {
    return globe
  }
  if (agentToolNames.has(normalizedToolName)) {
    return isNamedSubagent ? ['HatGlasses', HatGlasses] : wrench
  }
  return toolIcons.get(normalizedToolName) ?? wrench
}

const resolveEventIcon = (
  eventType: EventType,
  role: EventRole | undefined,
  toolName: string | undefined,
  isThinking: boolean | undefined,
  isNamedSubagent: boolean | undefined,
): NamedIcon => {
  if (eventType === 'tool_call') {
    return toolCallIcon(normalizeToolName(toolName), isNamedSubagent)
  }
  if (eventType === 'system') {
    return ['Minimize-2', Minimize2]
  }
  if (role === 'user') {
    return ['User', User]
  }
  if (role === 'assistant') {
    return isThinking ? ['Brain', Brain] : ['Bot', Bot]
  }
  return wrench
}

export const EventIcon = <Msg>(h: Html.H<Msg>, input: EventIconInput) => {
  const pulseClass =
    input.eventType === 'tool_call' && !input.isCompleted ? 'pulse-warning text-[var(--terminal-warning)]' : ''
  const iconClasses = cn(
    iconSizeClasses[input.size ?? 'lg'],
    'align-middle relative top-[1px]',
    pulseClass,
    input.class,
  )
  const [name, node] = resolveEventIcon(
    input.eventType,
    input.role,
    input.toolName,
    input.isThinking,
    input.isNamedSubagent,
  )

  return Icon(h, name, node, { class: iconClasses })
}

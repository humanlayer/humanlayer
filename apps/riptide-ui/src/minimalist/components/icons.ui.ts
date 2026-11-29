import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import type { IconNode } from 'lucide'
import { Bot, File, Globe, List, ListTodo, MessageCircle, Plug, Search, SquareTerminal, Wrench } from 'lucide'

import type { StepIcon } from '@/minimalist/lib/tools'

// Parallel to the lucide-react table in icons.tsx: the icon's lucide-react export name, and its data.
const STEP_ICONS: Record<StepIcon, readonly [string, IconNode]> = {
	file: ['File', File],
	terminal: ['SquareTerminal', SquareTerminal],
	search: ['Search', Search],
	bot: ['Bot', Bot],
	globe: ['Globe', Globe],
	todo: ['ListTodo', ListTodo],
	plug: ['Plug', Plug],
	list: ['List', List],
	message: ['MessageCircle', MessageCircle],
	tool: ['Wrench', Wrench],
}

export const StepGlyph = <Msg>(h: Html.H<Msg>, input: { readonly icon: StepIcon }) => {
	const [name, node] = STEP_ICONS[input.icon]
	return Icon(h, name, node, { class: 'i sm', strokeWidth: 1.6 })
}

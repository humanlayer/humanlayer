import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { CloudOff, LoaderCircle } from 'lucide'

import type { HostState } from '@/lib/host-state'

export interface LauncherHostStateNoticeProps {
	state: HostState
	message: string
}

export const LauncherHostStateNotice = <Msg>(h: Html.H<Msg>, input: LauncherHostStateNoticeProps) => {
	const isUnreachable = input.state === 'offline' || input.state === 'removed'
	return h.div
		.attrs({ role: 'status', 'data-host-state': input.state })
		.class(
			cn(
				'mt-2 flex items-center gap-2 px-1 text-xs',
				isUnreachable ? 'text-[var(--terminal-warning)]' : 'text-foreground',
			),
		)
		.children(
			isUnreachable
				? Icon(h, 'CloudOff', CloudOff, { class: 'size-3.5 shrink-0 text-[var(--terminal-warning)]' })
				: Icon(h, 'LoaderCircle', LoaderCircle, {
						class: 'size-3.5 shrink-0 animate-spin text-[var(--terminal-warning)]',
					}),
			h.p(input.message),
		)
}

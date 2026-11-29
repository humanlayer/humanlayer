import type { Html } from '@effect/ui/html'
import type { TaskWorkspaceSetupForHost } from '@humanlayer/db/tables/task-workspace-setup-for-host'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { ChevronRight, CircleCheck } from 'lucide'

const formatElapsed = (elapsedMs: number | null): string | null => {
	if (elapsedMs === null) {
		return null
	}
	if (elapsedMs < 1_000) {
		return '<1s'
	}
	const seconds = Math.round(elapsedMs / 1_000)
	if (seconds < 60) {
		return `${seconds}s`
	}
	return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

// Call: `WorkspaceSetupStrip(h, { row, elapsedMs, onViewWorkspace: ClickedViewWorkspace(), embedded })`; `onViewWorkspace` is the message the button sends, and the button shows only when it is given.
export const WorkspaceSetupStrip = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly row: TaskWorkspaceSetupForHost
		readonly elapsedMs: number | null
		readonly onViewWorkspace?: Msg | undefined
		readonly embedded?: boolean
	},
) => {
	const { row, elapsedMs, onViewWorkspace, embedded = false } = input
	const repoCount = row.workspace_setup_state.repos.length
	const skipCount = row.workspace_setup_state.acceptedSkips?.length ?? 0
	const elapsed = formatElapsed(elapsedMs)
	return h.div
		.class(
			embedded
				? 'mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3'
				: 'flex flex-wrap items-center justify-between gap-2 border border-[var(--terminal-success)]/30 bg-[var(--terminal-success)]/5 px-3 py-1.5',
		)
		.children(
			h.div
				.class('flex min-w-0 items-center gap-2 font-mono text-xs')
				.children(
					Icon(h, 'CircleCheck', CircleCheck, { class: 'size-3.5 shrink-0 text-[var(--terminal-success)]' }),
					h.span.class('font-medium uppercase tracking-[0.06em]').children('Workspace ready'),
					h.span
						.class('text-[11px] text-muted-foreground')
						.children(
							`${repoCount} ${repoCount === 1 ? 'repo' : 'repos'}${elapsed ? ` · ${elapsed}` : ''}${skipCount ? ` · ${skipCount} accepted ${skipCount === 1 ? 'skip' : 'skips'}` : ''}`,
						),
				),
			onViewWorkspace !== undefined
				? Button(h, { size: 'sm', variant: 'secondary', class: 'h-7 rounded-none px-2 text-xs' })
						.on('click', onViewWorkspace)
						.children('View workspace', Icon(h, 'ChevronRight', ChevronRight, { class: 'ml-1 size-4' }))
				: null,
		)
}

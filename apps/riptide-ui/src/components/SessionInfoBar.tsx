import { Button } from '@humanlayer/ui/components/button'
import { Input } from '@humanlayer/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { cn } from '@humanlayer/ui/lib/utils'
import { Monitor } from 'lucide-react'

import { useSessionDetail } from '@/components/session-detail/session-detail-context'
import { useSessionUiStore } from '@/hooks/stores/sessionUiStore'

import { SessionInfoBar as SessionInfoBarUi } from './SessionInfoBar.ui'

/**
 * The info bar above the conversation stream on the desktop session detail
 * page: working directory with copy/open-in-editor actions, diff-style and
 * terminal toggles, session labels, and ticket badge.
 */
export function SessionInfoBar() {
	const { session, host, canManageSession, canSendPrompt } = useSessionDetail()
	const toggleTaskTerminal = useSessionUiStore((state) => state.toggleTaskTerminal)

	return (
		<Island
			component={SessionInfoBarUi}
			props={{
				taskId: session.task_id,
				workingDirectory: session.working_directory,
				labels: session.labels,
				canManageSession,
				canSendPrompt,
				isColocated: host.isColocated,
			}}
			onEmit={() => {
				toggleTaskTerminal()
			}}
		/>
	)
}

export function HostRenameControl({
	hostDisplayName,
	renameOpen,
	renameValue,
	onOpenRename,
	onOpenChange,
	onRenameValueChange,
	onSaveRename,
	className,
}: {
	hostDisplayName?: string | null
	renameOpen: boolean
	renameValue: string
	onOpenRename: () => void
	onOpenChange: (open: boolean) => void
	onRenameValueChange: (value: string) => void
	onSaveRename: () => void
	className?: string
}) {
	if (!hostDisplayName) return null

	return (
		<Popover open={renameOpen} onOpenChange={onOpenChange}>
			<PopoverTrigger asChild>
				<button
					type="button"
					className={cn(
						'inline-flex h-5 min-w-0 items-center gap-1 text-sm hover:text-foreground transition-colors cursor-pointer',
						className,
					)}
					onClick={onOpenRename}
				>
					<span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
						<Monitor className="h-3 w-3 text-accent" />
					</span>
					<span className="min-w-0 truncate">{hostDisplayName}</span>
				</button>
			</PopoverTrigger>
			<PopoverContent className="w-64 p-3" align="end">
				<div className="space-y-2">
					<p className="text-xs font-medium">Rename host</p>
					<Input
						autoFocus
						value={renameValue}
						onChange={(e) => onRenameValueChange(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault()
								onSaveRename()
							}
						}}
						placeholder="Display name..."
						className="h-7 text-xs"
					/>
					<div className="flex justify-end gap-1">
						<Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => onOpenChange(false)}>
							Cancel
						</Button>
						<Button size="sm" className="h-6 text-xs" onClick={onSaveRename}>
							Save
						</Button>
					</div>
				</div>
			</PopoverContent>
		</Popover>
	)
}

import { Effect, Queue, Stream } from 'effect'
import { toast } from 'sonner'

import { setTerminalOpenEffect, terminalOpenStream } from '@/hooks/task-detail/useTaskTerminal.ui'
import { localHostIdStream } from '@/hooks/use-colocated.ui'
import { isPtyAvailable } from '@/integrations/desktop/pty'
import { taskOf, taskRowStream, taskSessionsStream } from '@/minimalist/lib/data.ui'
import { matchShortcut } from '@/minimalist/lib/shortcuts'

/** Where the task's shell starts, why this computer can't open it (or null), and whether it is open, given the stored flag. */
export function taskTerminalOf(input: {
	taskId: string
	task: { default_working_directory?: string | null } | null
	sessions: readonly { archived: boolean; host_id: string; working_directory: string | null }[]
	localHostId: string | null
	stored: boolean
}) {
	const { task, sessions } = input
	const latest = sessions.filter((session) => !session.archived).at(-1) ?? sessions.at(-1) ?? null
	const directory = latest?.working_directory || task?.default_working_directory || null
	const blocked = blockedReason(directory, latest?.host_id, input.localHostId)
	return { storageKey: `task-${input.taskId}`, directory, blocked, open: input.stored && !blocked }
}

/** Why this computer can't open the task's terminal, or null when it can. */
function blockedReason(
	directory: string | null,
	sessionHostId: string | undefined,
	localHostId: string | null,
): string | null {
	if (!isPtyAvailable()) return 'The terminal opens in the desktop app.'
	if (!directory) return 'This task has no working directory yet. Start a session first.'
	if (sessionHostId && sessionHostId !== localHostId)
		return 'This task runs on another host. The terminal opens only on the host that runs it.'
	return null
}

type TaskTerminal = ReturnType<typeof taskTerminalOf>

const sameTerminal = (left: TaskTerminal, right: TaskTerminal) =>
	left.directory === right.directory && left.blocked === right.blocked && left.open === right.open

// `useTaskTerminal(taskId)` as a Stream of `{ storageKey, directory, blocked, open }`: the task, its sessions, the local
// host id and the open flag (shared with the standard task page: `terminalOpenStream` in `hooks/task-detail/useTaskTerminal.ui`,
// one copy of the `terminal-open-task-<id>` storage), combined by `taskTerminalOf` above. Key the Subscription on [taskId]:
//   Subscription.make('terminal', [taskId], ([taskId]) => taskTerminalStream(taskId).pipe(Stream.map((terminal) => ChangedTerminal({ terminal }))))
// `close()` is `setTerminalOpenEffect(taskId, false)` from the same file.
export const taskTerminalStream = (taskId: string): Stream.Stream<TaskTerminal> =>
	Stream.zipLatestAll(
		taskRowStream(taskId),
		taskSessionsStream(taskId),
		localHostIdStream(),
		terminalOpenStream(taskId),
	).pipe(
		Stream.map(([taskRead, sessionsRead, localHostId, stored]) => {
			const { task, sessions } = taskOf(taskRead, sessionsRead)
			return taskTerminalOf({ taskId, task, sessions, localHostId, stored })
		}),
		Stream.changesWith(sameTerminal),
	)

// `useTaskTerminal(taskId).toggle()` for a Command body. A terminal this computer can't open says why instead, through
// Sonner, which `SonnerToastBridge` forwards to the minimalist toast.
export const toggleTaskTerminalEffect = (
	taskId: string,
	terminal: Pick<TaskTerminal, 'blocked' | 'open'>,
): Effect.Effect<void> => {
	const { blocked, open } = terminal
	if (blocked) {
		return Effect.sync(() => void toast(blocked))
	}
	return setTerminalOpenEffect(taskId, !open)
}

// `useTerminalShortcut(onToggle)` as a Stream of ⌘J presses, for as long as the Subscription is declared (declare it while
// the task page is mounted). It hears the key from inside the terminal too, and cancels it.
//   Subscription.make('terminal-shortcut', terminalShortcutStream().pipe(Stream.map(() => PressedTerminalShortcut())))
export const terminalShortcutStream = (): Stream.Stream<void> =>
	Stream.callback<void>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const onKey = (event: KeyboardEvent) => {
					if (event.isComposing || matchShortcut(event)?.id !== 'terminal') {
						return
					}
					event.preventDefault()
					Queue.offerUnsafe(queue, undefined)
				}
				window.addEventListener('keydown', onKey)
				return () => window.removeEventListener('keydown', onKey)
			}),
			(stop) => Effect.sync(stop),
		),
	)

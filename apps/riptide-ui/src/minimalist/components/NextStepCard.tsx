import type { Session } from '@humanlayer/db/tables/sessions'
import type { Task } from '@humanlayer/db/tables/tasks'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import { NextStepCard as NextStepCardPort, NextStepCardEvents } from '@/minimalist/components/NextStepCard.ui'
import type { HostView } from '@/minimalist/lib/data'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * The end of a phase: what the agent suggests next, and one button to start it
 * as a new session in the same task. Replaces the graph, the proceed button and
 * the phase tips. Hiding it folds it into a thin row for that session, which
 * stays folded until opened again; ⇧⌘⏎ still works while it is folded.
 */
export function NextStepCard({
	session,
	task,
	host,
}: {
	session: Session
	task: Pick<Task, 'id' | 'workspace_id'>
	host: HostView | null
}) {
	const { showToast } = useUi()
	return (
		<Island
			component={NextStepCardPort}
			props={{ session, task, host }}
			onEmit={(event) =>
				NextStepCardEvents.match(event, {
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}

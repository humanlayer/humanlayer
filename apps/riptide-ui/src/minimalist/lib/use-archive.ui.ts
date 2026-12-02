import { toast } from 'sonner'

import { readApi } from '@/effect-ui/query.ui'

export type ArchiveTarget = { kind: 'task' | 'session'; id: string }

// `useArchive().archive(target, archived)`: archive or restore a task or session, with an Undo toast either way.
// Archiving a task leaves its sessions alone so restoring it brings the thread back as it was. Resolves to whether it
// saved. Run it from a Command body: `Effect.promise(() => archiveTarget(target, archived))` to wait for it, or
// `Effect.sync(() => void archiveTarget(target, archived))` when the caller may go away first. The toasts go through
// Sonner, which `SonnerToastBridge` forwards to the minimalist toast, so the Undo outlives the component that archived.
export const archiveTarget = async (target: ArchiveTarget, archived: boolean): Promise<boolean> => {
	try {
		const api = readApi().client
		await (target.kind === 'task'
			? api.tasks.archive({ taskId: target.id, archived, cascadeToSessions: false })
			: api.sessions.update({ sessionId: target.id, archived }))
	} catch {
		toast(`Could not ${archived ? 'archive' : 'unarchive'} the ${target.kind}. Try again.`)
		return false
	}
	toast(`${target.kind === 'task' ? 'Task' : 'Session'} ${archived ? 'archived' : 'unarchived'}`, {
		action: { label: 'Undo', onClick: () => void archiveTarget(target, !archived) },
	})
	return true
}

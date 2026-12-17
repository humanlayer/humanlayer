import { eq, queryOnce } from '@tanstack/react-db'
import { type HistoryState, useNavigate, useRouter } from '@tanstack/react-router'

import { useSync } from '@/components/providers/SyncProvider'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'

export type PanelTab = 'review' | 'pr' | `artifact:${string}`

/**
 * A tab to switch to, optionally with a comment whose thread to show. For Review,
 * also a file to scroll to (a path, or a diff file ID from a link).
 */
export type PanelRequest = { tab: PanelTab; file?: string; comment?: string }
/** Where in a tab a link points. */
export type PanelFocus = Pick<PanelRequest, 'file' | 'comment'>

/** Navigation state that asks for the link again when the URL already names it (the same alert opened twice). */
export function relink(): HistoryState {
	return { relink: Date.now() } as HistoryState
}

/**
 * Open a task on a document, a document comment or a diff comment.
 * When you're already reading that task, you stay on the session you're in.
 */
export function useOpenInTask() {
	const navigate = useNavigate()
	const router = useRouter()
	const { sessionsCollection } = useSync()
	const sessionHere = async (taskId: string) => {
		const here = router.state.location
		if (here.pathname === `/tasks/${taskId}`) return (here.search as { session?: string }).session
		const open = /^\/sessions\/([^/]+)\/?$/.exec(here.pathname)?.[1]
		if (!open) return undefined
		const session = await queryOnce((q) =>
			q
				.from({ session: sessionsCollection })
				.where(({ session }) => eq(session.id, open))
				.findOne(),
		)
		return session?.task_id === taskId ? open : undefined
	}
	return async (taskId: string, search: { artifactId?: string; commentId?: string; diffCommentId?: string }) => {
		const session = await sessionHere(taskId)
		return navigate({ to: '/tasks/$taskId', params: { taskId }, search: { ...search, session }, state: relink() })
	}
}

/**
 * What a link asks the task for: a document (and comment) it names, or else the diff
 * comment or file it names. Notifications name a document comment with `commentId`; the
 * standard UI's copied links and Slack use `comment`.
 */
export function linkRequest(
	search: { artifactId?: string; commentId?: string; comment?: string; diffFileId?: string; diffCommentId?: string },
	artifacts: readonly Pick<TaskArtifact, 'id'>[],
	reviewable: boolean,
): PanelRequest | null {
	const comment = search.commentId ?? search.comment
	if (search.artifactId && artifacts.some((artifact) => artifact.id === search.artifactId))
		return comment ? { tab: `artifact:${search.artifactId}`, comment } : { tab: `artifact:${search.artifactId}` }
	if (reviewable && (search.diffFileId || search.diffCommentId))
		return { tab: 'review', file: search.diffFileId, comment: search.diffCommentId }
	return null
}

const scrolled = new WeakSet<PanelFocus>()

/**
 * A ref that scrolls its element into view once per request, however often the
 * element remounts after that (a file folded and opened, the agent editing the
 * file or document, a tab switch). Each new link is a new request and scrolls again.
 */
export function scrollOnce(request: PanelFocus | null | undefined, block: ScrollLogicalPosition) {
	return (element: HTMLElement | null) => {
		if (!element || !request || scrolled.has(request)) return
		scrolled.add(request)
		element.scrollIntoView({ block })
	}
}

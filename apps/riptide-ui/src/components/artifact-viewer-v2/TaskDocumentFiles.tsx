import type { ArtifactImageProps, ArtifactImageRenderer } from '@humanlayer/ui/artifact-viewer-v2'
import { cn } from '@humanlayer/ui/lib/utils'
import { useNavigate } from '@tanstack/react-router'
import { ImageOff } from 'lucide-react'
import { type MouseEvent, type ReactNode, use, useMemo } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'
import { SessionDetailContext } from '@/components/session-detail/session-detail-context'
import { ArtifactImagePreview } from '@/components/TaskArtifactInline'
import { useTaskDocumentFiles, useTaskDocumentImage } from '@/hooks/useTaskDocumentFiles'
import { unshownImageNote } from '@/lib/document-files'
import { getArtifactDisplayName } from '@/lib/task-artifact-path'

/**
 * How the viewer draws the images of the document `documentId`. A page without the app's data, like a
 * public share link, has nothing to look files up in, so its images load their paths as written.
 */
export function useTaskDocumentImageRenderer(documentId: string | undefined): ArtifactImageRenderer | undefined {
	const sync = use(SyncContext)
	return useMemo(() => {
		if (!sync || !documentId) return undefined
		return function DocumentImage(props: ArtifactImageProps) {
			return <TaskDocumentImage documentId={documentId} {...props} />
		}
	}, [sync, documentId])
}

/** An image of a task's document, shown like an image artifact in the conversation. */
export function TaskDocumentImage({ documentId, src, alt, title }: ArtifactImageProps & { documentId: string }) {
	const image = useTaskDocumentImage(documentId, src)
	if (image.kind === 'url') return <img src={src} alt={alt} title={title} className="max-w-full" />
	if (image.url) return <ArtifactImagePreview url={image.url} alt={alt || getArtifactDisplayName(src)} />
	if (image.isLoading) return <span className="inline-block min-h-24" />
	const note = unshownImageNote(image.kind === 'host' ? 'host' : image.isError ? 'error' : 'missing', src)
	return (
		<span
			className={cn(
				'mx-0.5 inline-flex max-w-full items-center gap-1 border border-border px-1.5 py-0.5 align-middle',
				'font-mono text-[0.875em] font-medium text-muted-foreground',
			)}
			title={note}
			role="img"
			aria-label={note}
			data-testid="unshown-image-chip"
		>
			<ImageOff className="h-3.5 w-3.5 shrink-0" />
			<span className="truncate">{alt || getArtifactDisplayName(src)}</span>
		</span>
	)
}

/**
 * Opens a task file that a link in the document names, the way an artifact chip in the conversation
 * opens it. Web addresses, anchors and paths the task doesn't have keep what the browser does with them.
 */
export function TaskDocumentFileLinks({
	documentId,
	children,
}: {
	documentId: string | undefined
	children: ReactNode
}) {
	const sync = use(SyncContext)
	if (!sync || !documentId) return children
	return <WiredTaskDocumentFileLinks documentId={documentId}>{children}</WiredTaskDocumentFileLinks>
}

function WiredTaskDocumentFileLinks({ documentId, children }: { documentId: string; children: ReactNode }) {
	const files = useTaskDocumentFiles(documentId)
	const sessionDetail = use(SessionDetailContext)
	const navigate = useNavigate()
	const open = (event: MouseEvent<HTMLDivElement>) => {
		if (!(event.target instanceof Element)) return
		const href = event.target.closest('.ProseMirror a[href]')?.getAttribute('href')
		if (!href) return
		const file = files.find(href)
		const artifact = file.kind === 'task' ? file.artifact : undefined
		const taskId = artifact?.task_id
		if (!artifact || !taskId) return
		event.preventDefault()
		// The comment layer under the link would start a comment on the block.
		event.stopPropagation()
		if (sessionDetail?.session.task_id === taskId) sessionDetail.artifactPanel.handleArtifactClick(artifact.id)
		else void navigate({ to: '/tasks/$taskId', params: { taskId }, search: { artifactId: artifact.id } })
	}
	return (
		<div className="contents" onClickCapture={open}>
			{children}
		</div>
	)
}

import type { ArtifactImageProps, ArtifactImageRenderer } from '@humanlayer/ui/artifact-viewer-v2'
import { cn } from '@humanlayer/ui/lib/utils'
import { useNavigate } from '@tanstack/react-router'
import { ImageOff } from 'lucide-react'
import { type MouseEvent, type ReactNode, use, useMemo } from 'react'

import { SyncContext } from '@/components/providers/SyncContext'
import { SessionDetailContext } from '@/components/session-detail/session-detail-context'
import { ArtifactImagePreview } from '@/components/TaskArtifactInline'
import { useTaskDocumentFiles, useTaskDocumentImage } from '@/hooks/useTaskDocumentFiles'
import { isBrowserAddress, unshownImageNote } from '@/lib/document-files'
import { getArtifactDisplayName } from '@/lib/task-artifact-path'

/**
 * How the viewer draws the images of the document `documentId`. A page without the app's data, like a
 * public share link, shares only the document, so it loads web addresses and names the task's files.
 */
export function useTaskDocumentImageRenderer(documentId: string | undefined): ArtifactImageRenderer | undefined {
	const sync = use(SyncContext)
	return useMemo(() => {
		if (!documentId) return undefined
		if (!sync) return SharedDocumentImage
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
	return <UnshownImage note={note} name={alt || getArtifactDisplayName(src)} />
}

/** An image of a document on a public share link. Other files of the task are not shared, so not loaded. */
function SharedDocumentImage({ src, alt, title }: ArtifactImageProps) {
	if (isBrowserAddress(src)) return <img src={src} alt={alt} title={title} className="max-w-full" />
	return <UnshownImage note={unshownImageNote('unshared', src)} name={alt || getArtifactDisplayName(src)} />
}

/** The short note in place of an image that can't be shown: its name, and why in the tooltip. */
function UnshownImage({ note, name }: { note: string; name: string }) {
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
			<span className="truncate">{name}</span>
		</span>
	)
}

/**
 * Opens a task file that a link in the document names, the way an artifact chip in the conversation
 * opens it. Web addresses and anchors keep what the browser does with them. Any other path is not
 * an address the browser can open: followed, it would open a page of the app that isn't there, so
 * a path the task doesn't have, or one on a page without the app's data, does nothing.
 */
export function TaskDocumentFileLinks({
	documentId,
	children,
}: {
	documentId: string | undefined
	children: ReactNode
}) {
	const sync = use(SyncContext)
	if (!sync || !documentId) return <FileLinks>{children}</FileLinks>
	return <WiredTaskDocumentFileLinks documentId={documentId}>{children}</WiredTaskDocumentFileLinks>
}

function WiredTaskDocumentFileLinks({ documentId, children }: { documentId: string; children: ReactNode }) {
	const files = useTaskDocumentFiles(documentId)
	const sessionDetail = use(SessionDetailContext)
	const navigate = useNavigate()
	const open = (href: string, event: MouseEvent<HTMLDivElement>) => {
		const file = files.find(href)
		const artifact = file.kind === 'task' ? file.artifact : undefined
		const taskId = artifact?.task_id
		if (!artifact || !taskId) return
		// The comment layer under the link would start a comment on the block.
		event.stopPropagation()
		if (sessionDetail?.session.task_id === taskId) sessionDetail.artifactPanel.handleArtifactClick(artifact.id)
		else void navigate({ to: '/tasks/$taskId', params: { taskId }, search: { artifactId: artifact.id } })
	}
	return <FileLinks onOpen={open}>{children}</FileLinks>
}

/** Keeps the browser from following links to files, and hands a clicked one to `onOpen`. */
function FileLinks({
	onOpen,
	children,
}: {
	onOpen?: (href: string, event: MouseEvent<HTMLDivElement>) => void
	children: ReactNode
}) {
	const follow = (event: MouseEvent<HTMLDivElement>) => {
		if (!(event.target instanceof Element)) return
		const href = event.target.closest('.ProseMirror a[href]')?.getAttribute('href')
		if (!href || isBrowserAddress(href)) return
		event.preventDefault()
		if (event.type === 'click') onOpen?.(href, event)
	}
	return (
		<div className="contents" onClickCapture={follow} onAuxClickCapture={follow}>
			{children}
		</div>
	)
}

import { ChevronRight, FileText, Folder, FolderUp, Image } from 'lucide-react'
import { type CSSProperties, useRef, useState } from 'react'

import { type SharedFolder, useSharedFolders } from '@/hooks/live-queries/useSharedFolders'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts'
import { useMountEffect } from '@/hooks/useMountEffect'
import { type ArtifactFolder, artifactTree, viewerFor } from '@/minimalist/lib/artifact-tree'
import { artifactName } from '@/minimalist/lib/artifacts'
import { useTaskArtifacts } from '@/minimalist/lib/data'
import { plural } from '@/minimalist/lib/format'
import { useRemembered } from '@/minimalist/lib/use-remembered'

import { ArtifactFolderMenu, ArtifactRowMenu } from './TaskNavMenus'

type Selection = {
	taskId: string
	/** The open artifact, if one is. */
	selected: TaskArtifact | undefined
	onOpen: (artifact: TaskArtifact) => void
}

/** A task's artifacts: documents first, then folders you can expand. Key it by task. */
export function ArtifactTree({
	taskId,
	selectedId,
	onOpen,
}: {
	taskId: string
	selectedId: string | undefined
	onOpen: (artifact: TaskArtifact) => void
}) {
	const artifacts = useTaskArtifacts(taskId)
	const sharedFolders = useSharedFolders(taskId)
	const { documents, folders } = artifactTree(artifacts, sharedFolders)
	const isEmpty = documents.length === 0 && folders.length === 0
	const selected = artifacts
		.concat(sharedFolders.flatMap((folder) => folder.artifacts))
		.find((artifact) => artifact.id === selectedId)
	return (
		<>
			{isEmpty ? <div className="empty">No artifacts yet</div> : null}
			<ArtifactRows artifacts={documents} folders={folders} depth={0} selection={{ taskId, selected, onOpen }} />
		</>
	)
}

function ArtifactRows({
	artifacts,
	folders,
	depth,
	selection,
}: {
	artifacts: TaskArtifact[]
	folders: ArtifactFolder[]
	depth: number
	selection: Selection
}) {
	return (
		<>
			{artifacts.map((artifact) => (
				<ArtifactRow
					key={artifact.id}
					artifact={artifact}
					depth={depth}
					selected={artifact.id === selection.selected?.id}
					onOpen={() => selection.onOpen(artifact)}
				/>
			))}
			{folders.map((folder) => {
				// A row that stands for several folders goes by the first, so it stays open when a file joins that one.
				const name = folder.path.slice(0, -folder.label.length) + folder.label.split('/')[0]
				return <ArtifactFolderRow key={name} name={name} folder={folder} depth={depth} selection={selection} />
			})}
		</>
	)
}

/** A folder in the outline: click expands it, right-click opens its menu. It starts collapsed. */
function ArtifactFolderRow({
	name,
	folder,
	depth,
	selection,
}: {
	/** What the row is remembered by. */
	name: string
	folder: ArtifactFolder
	depth: number
	selection: Selection
}) {
	// Menu marks its anchor expanded and collapsed, which would overwrite the button's own state.
	const anchor = useRef<HTMLSpanElement>(null)
	const [menu, setMenu] = useState(false)
	const [open, setOpen] = useRemembered(`hl-min-open-folders:${selection.taskId}`, name)
	const { selected } = selection
	const share = folder.shared?.name === folder.path ? folder.shared : undefined
	const Icon = share ? FolderUp : Folder
	const source = share ? sourceOf(share) : null
	const count = share?.isUnreadable ? null : folder.fileCount
	return (
		<>
			{selected?.file_name.startsWith(`${folder.path}/`) ? (
				<Reveal key={selected.id} onMount={() => setOpen(true)} />
			) : null}
			<button
				type="button"
				className={`row folder${open ? ' open' : ''}`}
				style={indent(depth)}
				aria-expanded={open}
				aria-label={[folder.label, count === null ? null : plural(count, 'artifact'), source]
					.filter((part) => part !== null)
					.join(', ')}
				title={source ?? folder.path}
				onClick={() => setOpen(!open)}
				onContextMenu={(event) => {
					event.preventDefault()
					setMenu(true)
				}}
			>
				<ChevronRight className="i chev" strokeWidth={1.6} />
				<Icon className="i" strokeWidth={1.6} />
				<span className="t" ref={anchor}>
					{folder.label}
				</span>
				<span className="meta">{count}</span>
			</button>
			{menu ? (
				<ArtifactFolderMenu
					anchor={anchor}
					taskId={selection.taskId}
					path={folder.path}
					shared={folder.shared}
					onClose={() => setMenu(false)}
				/>
			) : null}
			{open ? (
				<ArtifactRows
					artifacts={folder.artifacts}
					folders={folder.folders}
					depth={depth + 1}
					selection={selection}
				/>
			) : null}
			{open && share && folder.fileCount === 0 ? (
				<div className="empty in-folder" style={indent(depth + 1)}>
					{share.isUnreadable
						? "You can't open the task these artifacts are in. Ask its owner for access."
						: share.sourceTask
							? 'No artifacts in this folder'
							: 'Loading…'}
				</div>
			) : null}
		</>
	)
}

/** Where a shared folder comes from. It doesn't name a task you can't open. */
function sourceOf(share: SharedFolder): string {
	return `Shared from ${share.sourceTask?.name || 'another task'}, read-only`
}

/** Runs once for each artifact you open in a folder, so you can still collapse the folder while it is open. */
function Reveal({ onMount }: { onMount: () => void }) {
	useMountEffect(() => onMount())
	return null
}

/** An artifact in the outline: click opens it beside the thread, right-click opens its menu. */
function ArtifactRow({
	artifact,
	depth,
	selected,
	onOpen,
}: {
	artifact: TaskArtifact
	depth: number
	selected: boolean
	onOpen: () => void
}) {
	const anchor = useRef<HTMLButtonElement>(null)
	const [menu, setMenu] = useState(false)
	return (
		<>
			<button
				ref={anchor}
				type="button"
				className={`row${depth > 0 ? ' in-folder' : ''}${selected ? ' sel' : ''}`}
				style={indent(depth)}
				aria-current={selected ? 'page' : undefined}
				title={artifact.file_name}
				onClick={onOpen}
				onContextMenu={(event) => {
					event.preventDefault()
					setMenu(true)
				}}
			>
				<ArtifactIcon artifact={artifact} />
				<span className="t">{artifactName(artifact.file_name)}</span>
			</button>
			{menu ? <ArtifactRowMenu anchor={anchor} artifact={artifact} onClose={() => setMenu(false)} /> : null}
		</>
	)
}

function ArtifactIcon({ artifact }: { artifact: TaskArtifact }) {
	const Icon = viewerFor(artifact) === 'image' ? Image : FileText
	return <Icon className="i" strokeWidth={1.6} />
}

/** How deep a row sits, for the stylesheet. */
function indent(depth: number) {
	return { '--depth': depth } as CSSProperties
}

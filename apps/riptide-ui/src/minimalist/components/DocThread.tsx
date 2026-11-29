import type { Task } from '@humanlayer/db/tables/tasks'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useDraftField } from '@humanlayer/ui/hooks/use-draft-field'
import { useState } from 'react'

import {
	ResolvedThreads as ResolvedThreadsPort,
	ThreadCard as ThreadCardPort,
} from '@/minimalist/components/DocThread.ui'
import type { Thread } from '@/minimalist/lib/artifact-comments'
import type { PanelFocus } from '@/minimalist/lib/thread-panel'

/** Saving fails at once only before the account has loaded; the box stays open with the text. */
export const UNSAVED_COMMENT = 'Could not save the comment. Your account is still loading; try again in a moment.'

/** What the thread card needs to know about the document it sits in. */
export type DocContext = {
	task: Pick<Task, 'id' | 'resource_owner_user_id'>
	artifactId: string
	fileName: string
	/** Where "Send to the agent" posts the thread. */
	sessionId: string | null
}

/** An open thread: its comments, then Reply and Resolve. Your own comments can be edited or deleted. */
export function ThreadCard({ thread, doc, focus }: { thread: Thread; doc: DocContext; focus?: PanelFocus }) {
	return (
		<Island component={ThreadCardPort} props={{ thread, doc, focus }} islandKey={`doc-thread-${thread.root.id}`} />
	)
}

/** Resolved threads, folded away at the end of the document until you want them back. */
export function ResolvedThreads({ threads, doc }: { threads: Thread[]; doc: DocContext }) {
	return (
		<Island component={ResolvedThreadsPort} props={{ threads, doc }} islandKey={`doc-resolved-${doc.artifactId}`} />
	)
}

/**
 * You opened the box to type in it: it takes focus, with the caret at the end of any text (editing
 * adds to a comment), and scrolls up far enough if it opened below the fold. Module level, so it
 * runs once per box rather than on each keystroke.
 */
function openBox(box: HTMLDivElement | null) {
	const field = box?.querySelector('textarea')
	field?.focus({ preventScroll: true })
	field?.setSelectionRange(field.value.length, field.value.length)
	box?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}

/**
 * A comment being written. Its text is kept as a draft under `draftKey`, so it survives a reload,
 * a route change or a closed panel: Escape closes the box and keeps the draft, Discard throws it away.
 * Saving clears it unless `onSave` returns false.
 */
export function CommentBox({
	placeholder,
	action,
	quote,
	draftKey,
	initial = '',
	focus = true,
	onSave,
	onClose,
}: {
	placeholder: string
	/** The save button's label. */
	action: string
	/** The selected words the comment is about. */
	quote?: string | null
	/** Where the unsent text is kept; one of `draftSessionStorageKeys`. */
	draftKey: string
	/** The comment being edited, when there is no draft of the edit. */
	initial?: string
	/** Take focus on opening. Off for a box reopened from a draft, so the page doesn't jump to it. */
	focus?: boolean
	onSave: (text: string) => boolean | void
	onClose: () => void
}) {
	const draft = useDraftField(draftKey)
	// Seeded once; after that the box owns its text, so emptying the field doesn't bring the comment back.
	const [text, setLocalText] = useState(() => draft.value || initial)
	const setText = (next: string) => {
		setLocalText(next)
		// An edit that matches the comment is no draft.
		if (next === initial) draft.clear()
		else draft.setValue(next)
	}
	const changed = text.trim() !== '' && text !== initial
	const save = () => {
		if (!text.trim()) return
		if (onSave(text.trim()) !== false) draft.clear()
	}
	return (
		<div className="acompose" ref={focus ? openBox : undefined}>
			{quote ? <blockquote className="aquote">{quote}</blockquote> : null}
			<textarea
				rows={2}
				placeholder={placeholder}
				value={text}
				onChange={(event) => setText(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === 'Escape') onClose()
					if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
						event.preventDefault()
						save()
					}
				}}
			/>
			<div className="acts">
				<button
					type="button"
					className="btn ghost"
					title={changed ? 'Close and throw away what you wrote' : undefined}
					onClick={() => {
						draft.clear()
						onClose()
					}}
				>
					{changed ? 'Discard' : 'Cancel'}
				</button>
				<button type="button" className="btn primary" disabled={!text.trim()} onClick={save}>
					{action} <span className="kbd inv">⌘⏎</span>
				</button>
			</div>
		</div>
	)
}

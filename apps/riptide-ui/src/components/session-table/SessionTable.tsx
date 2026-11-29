import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import type { OrgMember } from '@/hooks/useOrgMembers'

import { SessionTable as SessionTableUi, SessionTableEvents } from './SessionTable.ui'
import type { TableSession } from './types'
import type { SessionFocusCursor } from './WiredSessionTableRow'

export interface SessionTableProps {
	sessions: TableSession[]
	/** Controlled focus is reserved for provider-free demos. App callers omit this for store-backed rows. */
	focusedSessionId?: string | null
	/** Selects the store cursor for app-backed rows. */
	focusCursor?: SessionFocusCursor

	// View mode
	isArchivedView?: boolean
	isDraftsView?: boolean
	hideTaskColumn?: boolean
	compactMode?: boolean

	// Inline editing (controlled from outside)
	editingSessionId?: string | null
	onEditingChange?: (sessionId: string | null) => void

	// Navigation callbacks
	onFocusSession: (session: TableSession) => void
	onBlurSession: () => void
	onActivateSession: (session: TableSession) => void
	onActivateDraft?: (session: TableSession) => void

	// Action callbacks
	onSaveTitle: (sessionId: string, newTitle: string) => void
	/** Called when user clicks Archive in row menu - receives session data */
	onOpenArchiveDialog?: (session: TableSession) => void
	/** Called when user clicks Bypass Permissions in row menu - receives session data */
	onOpenBypassDialog?: (session: TableSession) => void

	// Empty state callbacks
	onCreateSession?: () => void
	onOpenCommandPalette?: () => void
	onNavigateToSessions?: () => void

	/** Hide share link action on session rows (when parent task is not shared with org) */
	isShareLinkHidden?: boolean
	/** Hide archive action in session row menu (for shared tasks viewed by non-owners) */
	isArchiveActionHidden?: boolean
	/** Hide bypass permissions action in session row menu (for shared tasks viewed by non-owners) */
	isBypassActionHidden?: boolean

	/** Show "Created By" column with user avatar and name (for shared tasks) */
	showCreatedBy?: boolean

	/** Map of org members keyed by user id. Required when `showCreatedBy` is true so rows can render avatar/name. */
	orgMembers?: Map<string, OrgMember>

	// Styling
	className?: string
	stickyHeader?: boolean
}

export const SessionTable: FC<SessionTableProps> = ({
	sessions,
	focusedSessionId,
	focusCursor = 'session',
	isArchivedView = false,
	isDraftsView = false,
	hideTaskColumn = false,
	compactMode = false,
	editingSessionId,
	onEditingChange,
	onFocusSession,
	onBlurSession,
	onActivateSession,
	onActivateDraft,
	onSaveTitle,
	onOpenArchiveDialog,
	onOpenBypassDialog,
	onCreateSession,
	onOpenCommandPalette,
	onNavigateToSessions,
	isShareLinkHidden = false,
	isArchiveActionHidden = false,
	isBypassActionHidden = false,
	showCreatedBy = false,
	orgMembers,
	className,
	stickyHeader = false,
}) => {
	const sessionOf = (sessionId: string) => sessions.find((session) => session.id === sessionId)
	const withSession = (sessionId: string, run: (session: TableSession) => void) => {
		const session = sessionOf(sessionId)
		if (session) run(session)
	}

	return (
		<Island
			component={SessionTableUi}
			props={{
				sessions,
				focusedSessionId,
				focusCursor,
				isArchivedView,
				isDraftsView,
				hideTaskColumn,
				compactMode,
				editingSessionId,
				controlsEditing: onEditingChange !== undefined,
				isShareLinkHidden,
				isArchiveActionHidden,
				isBypassActionHidden,
				showCreatedBy,
				orgMembers,
				className,
				stickyHeader,
			}}
			onEmit={(event) =>
				SessionTableEvents.match(event, {
					RequestedChangeEditing: ({ sessionId }) => onEditingChange?.(sessionId),
					RequestedSaveTitle: ({ sessionId, title }) => onSaveTitle(sessionId, title),
					ClickedRow: ({ sessionId }) =>
						withSession(sessionId, (session) => {
							if (session.status === 'draft' && onActivateDraft) {
								onActivateDraft(session)
							} else {
								onActivateSession(session)
							}
						}),
					EnteredRow: ({ sessionId }) => withSession(sessionId, onFocusSession),
					LeftRow: () => onBlurSession(),
					RequestedOpenArchiveDialog: ({ sessionId }) =>
						withSession(sessionId, (session) => onOpenArchiveDialog?.(session)),
					RequestedOpenBypassDialog: ({ sessionId }) =>
						withSession(sessionId, (session) => onOpenBypassDialog?.(session)),
					RequestedCreateSession: () => onCreateSession?.(),
					RequestedOpenCommandPalette: () => onOpenCommandPalette?.(),
					RequestedNavigateToSessions: () => onNavigateToSessions?.(),
				})
			}
		/>
	)
}

// Export a ref-based API for external control of editing
export interface SessionTableHandle {
	startEdit: (sessionId: string, currentTitle: string) => void
	cancelEdit: () => void
	isEditing: () => boolean
	getEditingSessionId: () => string | null
}

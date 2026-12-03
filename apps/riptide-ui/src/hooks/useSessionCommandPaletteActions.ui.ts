import type { NextStepSuggestion } from '@humanlayer/db/zodschemas/next-step'
import type { DiffStyle } from '@humanlayer/ui/components/diff-style-provider.ui'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Data, type Stream } from 'effect'
import {
	Archive,
	CircleStop,
	Clipboard,
	Cpu,
	Folder,
	FolderOpen,
	FolderPlus,
	type IconNode,
	IterationCw,
	Link as LinkIcon,
	MessageSquareText,
	ShieldOff,
	SkipForward,
	Split,
	SquareSplitHorizontal,
	SquareSplitVertical,
	StepForward,
	Terminal,
	Users,
} from 'lucide'
import { toast } from 'sonner'

import type { autoAdvanceConfigOf, iterateSlashCommandOf } from '@/hooks/session-detail/useSessionAutoAdvance.ui'
import type { lastNextStepSuggestionOf } from '@/hooks/session-detail/useSessionNextStep.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { CommandPaletteAction } from '@/hooks/useCommandPaletteAction.ui'
import { hotkeysCatalog, type KeybindingDisplays } from '@/hotkeysCatalog'
import type { ArtifactViewerMode } from '@/lib/artifact-viewer-mode'
import { getContextWarningThreshold } from '@/lib/context-warning'
import { openWorkingDirectoryInEditor } from '@/lib/file-opener'
import { isDesktop } from '@/lib/utils'
import { copySessionDeepLink, copyTaskDeepLink } from '@/utils/sharing-links'

// `useSessionCommandPaletteActions(...)` and `useLegacyArtifactCommentCommandPaletteActions(...)` as functions that
// return the actions the hooks registered, in their registration order. The owner builds them in `view`/`update` from
// what it holds and registers each one whose `action.enabled` is not `false` (as the hooks did) with
// `commandPaletteActionStream` / `updateCommandPaletteAction` from `./useCommandPaletteAction.ui`, one token per id
// (`SESSION_PALETTE_ACTION_IDS`, made once in `init`):
//   - `keybindingDisplays`: `keybindingDisplaysStream()` (`./useKeybindingDisplays.ui`); `diffStyle`: `diffStyleStream()`.
//   - What the hooks took as `host`, `permissionControls`, `autoAdvance`, `fork`, `sendControls`, `nextStep` and the
//     `set...` callbacks arrives as the fields it read (`isColocated`, `onToggleModelSelector`, ...): the owner passes
//     the functions that send its messages.
// The palette's `icon` is a React component until the palette is ported, so each action carries its icon as data.

export type PaletteIcon = Data.TaggedEnum<{
	Lucide: { readonly name: string; readonly node: IconNode }
	Text: { readonly text: string }
}>
export const PaletteIcon = Data.taggedEnum<PaletteIcon>()

export interface SessionPaletteAction {
	readonly action: Omit<CommandPaletteAction, 'icon'>
	readonly icon: PaletteIcon
}

const lucideIcon = (name: string, node: IconNode): PaletteIcon => PaletteIcon.Lucide({ name, node })

export interface SessionPaletteSession {
	readonly id: string
	readonly task_id: string | null
	readonly permissions_mode: string | null
	readonly coding_agent_session_id: string | null
	readonly status: string
	readonly working_directory: string | null
	readonly context_window_tokens: number | null
	readonly provider: string | null
	readonly model: string | null
}

export type CommentDeliveryOwner = ArtifactViewerMode['commentDeliveryOwner']

// The settings store's diff style, now and after each change.
export const diffStyleStream = (): Stream.Stream<DiffStyle> =>
	zustandStream(useSettingsStore, (state) => state.diffStyle)

export const readDiffStyle = (): DiffStyle => useSettingsStore.getState().diffStyle

export const SEND_ALL_COMMENTS_ID = 'send-all-artifact-comments-to-agent'
export const SEND_ALL_COMMENTS_AND_RESOLVE_ID = 'send-all-artifact-comments-to-agent-and-resolve'

// `useLegacyArtifactCommentCommandPaletteActions(commentDeliveryOwner, enabled)`. `sendAll` and `sendAllAndResolve` are the
// two callbacks of `useSelectedArtifactCommentActions` (`./useSelectedArtifactCommentActions.ui`, as Commands).
export const legacyArtifactCommentPaletteActions = (input: {
	readonly commentDeliveryOwner: CommentDeliveryOwner
	readonly enabled?: boolean
	readonly canSendAll: boolean
	readonly sendAll: () => void
	readonly sendAllAndResolve: () => void
}): ReadonlyArray<SessionPaletteAction> => {
	const legacyOwnsDelivery = (input.enabled ?? true) && input.commentDeliveryOwner === 'legacy'
	const icon = lucideIcon('MessageSquareText', MessageSquareText)
	return [
		{
			action: {
				id: SEND_ALL_COMMENTS_ID,
				label: 'Send All Comments to Agent',
				enabled: legacyOwnsDelivery && input.canSendAll,
				onSelect: input.sendAll,
			},
			icon,
		},
		{
			action: {
				id: SEND_ALL_COMMENTS_AND_RESOLVE_ID,
				label: 'Send All Comments to Agent and Resolve',
				enabled: legacyOwnsDelivery && input.canSendAll,
				onSelect: input.sendAllAndResolve,
			},
			icon,
		},
	]
}

export interface SessionCommandPaletteActionsInput {
	readonly session: SessionPaletteSession | null | undefined
	readonly canManageSession: boolean
	readonly canSendPrompt: boolean
	readonly isReadyForInput: boolean
	readonly isColocated: boolean
	readonly keybindingDisplays: KeybindingDisplays
	readonly diffStyle: DiffStyle
	readonly commentDeliveryOwner: CommentDeliveryOwner
	readonly canSendAllComments: boolean
	readonly sendAllComments: () => void
	readonly sendAllCommentsAndResolve: () => void
	readonly toggleTaskTerminal: () => void
	readonly onArchiveSession: () => void
	readonly onOpenTaskAssignment: () => void
	readonly onToggleModelSelector: () => void
	readonly onOpenMultiplayerPrompting: () => void
	readonly handleBypassPermissions: () => void
	readonly handleAutoAcceptToggle: () => void
	readonly handleInterrupt: () => unknown
	readonly autoAdvance: {
		readonly isAutoAdvanceEnabled: boolean
		readonly autoAdvanceConfig: ReturnType<typeof autoAdvanceConfigOf>
		readonly iterateSlashCommand: ReturnType<typeof iterateSlashCommandOf>
		readonly handleAutoAdvanceToggle: () => void
		readonly handleIterateInNewSession: () => void
	}
	readonly fork: {
		readonly isForkMode: boolean
		readonly userMessageCount: number
		readonly handleEnterForkMode: () => void
	}
	readonly nextStep: {
		readonly siblingSessionId: string | null
		readonly handleNavigateToSibling: () => void
		readonly lastNextStepEventId: string | null
		readonly lastNextStepSuggestion: ReturnType<typeof lastNextStepSuggestionOf>
		readonly handleRowProceedToNextStep: (eventId: string, suggestion: NextStepSuggestion) => void
	}
}

// The ids this file registers, in order, for the owner's tokens.
export const SESSION_PALETTE_ACTION_IDS = [
	SEND_ALL_COMMENTS_ID,
	SEND_ALL_COMMENTS_AND_RESOLVE_ID,
	'multiplayer-prompting',
	'toggle-terminal',
	'bypass-permissions',
	'auto-accept-edits',
	'fork-session',
	'copy-coding-agent-session-id',
	'copy-session-url',
	'copy-task-url',
	'attach-file',
	'auto-advance',
	'archive-session',
	'interrupt-session',
	'proceed-to-next-step',
	'iterate-in-new-session',
	'switch-model',
	'add-session-to-task',
	'copy-working-directory',
	'open-working-directory-in-editor',
	'toggle-diff-view',
] as const

// `useCopyToClipboard`'s copy: the clipboard API, or a hidden textarea when it is missing or rejects.
const oldSchoolCopy = (text: string) => {
	const tempTextArea = document.createElement('textarea')
	tempTextArea.value = text
	document.body.appendChild(tempTextArea)
	tempTextArea.select()
	document.execCommand('copy')
	document.body.removeChild(tempTextArea)
}

const copyToClipboard = async (text: string): Promise<void> => {
	try {
		if (navigator.clipboard?.writeText === undefined) {
			throw new Error('writeText not supported')
		}
		await navigator.clipboard.writeText(text)
	} catch {
		oldSchoolCopy(text)
	}
}

const TRANSITIONING_STATUSES = ['launching', 'interrupt_requested', 'waiting_for_agent', 'resuming']

const canInterrupt = (status: string | undefined) =>
	status === 'running' || status === 'needs_approval' || status === 'waiting_for_usage_limit'

// Same gating as the option+enter hotkey: only offered once the context window is past the warning threshold, an
// iterate slash command exists, and the session isn't running or transitioning.
const canIterate = (input: SessionCommandPaletteActionsInput): boolean => {
	const { session } = input
	return (
		input.canManageSession &&
		Boolean(input.autoAdvance.iterateSlashCommand) &&
		session?.context_window_tokens != null &&
		session.context_window_tokens >= getContextWarningThreshold(session.provider, session.model) &&
		session.status !== 'running' &&
		!TRANSITIONING_STATUSES.includes(session.status)
	)
}

const attachFile = () => {
	const fileInput = document.querySelector('input[type="file"][multiple]')
	if (fileInput instanceof HTMLInputElement) {
		fileInput.click()
	}
}

// Same settings toggle as the diff-style button in SessionInfoBar.
const toggleDiffStyle = () => {
	const settings = useSettingsStore.getState()
	settings.setDiffStyle(settings.diffStyle === 'split' ? 'unified' : 'split')
}

// Single-step version of the cmd+shift+enter hotkey's two-step machine: palette selection is explicit intent, so it
// opens the draft launcher (or the existing sibling session) directly instead of scrolling the next-step row into
// view first.
const proceedToNextStep = (nextStep: SessionCommandPaletteActionsInput['nextStep']) => {
	const { siblingSessionId, lastNextStepEventId, lastNextStepSuggestion } = nextStep
	if (siblingSessionId) {
		nextStep.handleNavigateToSibling()
		return
	}
	if (!lastNextStepEventId || !lastNextStepSuggestion) {
		return
	}
	nextStep.handleRowProceedToNextStep(lastNextStepEventId, lastNextStepSuggestion)
}

export const sessionCommandPaletteActions = (
	input: SessionCommandPaletteActionsInput,
): ReadonlyArray<SessionPaletteAction> => {
	const { session, canManageSession, canSendPrompt, isReadyForInput, isColocated, keybindingDisplays } = input
	const { autoAdvance, fork, nextStep } = input
	const { isAutoAdvanceEnabled, autoAdvanceConfig } = autoAdvance
	const { siblingSessionId, lastNextStepEventId, lastNextStepSuggestion } = nextStep
	const { shortcuts: sessionShortcuts } = hotkeysCatalog.sessionDetail
	const { shortcuts: desktopShortcuts } = hotkeysCatalog.desktopApp
	const sessionId = session?.id
	const taskId = session?.task_id
	const workingDirectory = session?.working_directory ?? null
	const codingAgentSessionId = session?.coding_agent_session_id

	const comments = legacyArtifactCommentPaletteActions({
		commentDeliveryOwner: input.commentDeliveryOwner,
		enabled: canSendPrompt,
		canSendAll: input.canSendAllComments,
		sendAll: input.sendAllComments,
		sendAllAndResolve: input.sendAllCommentsAndResolve,
	})

	return [
		...comments,
		{
			action: {
				id: 'multiplayer-prompting',
				label: 'Multiplayer Prompting',
				enabled: canManageSession && Boolean(session),
				onSelect: input.onOpenMultiplayerPrompting,
			},
			icon: lucideIcon('Users', Users),
		},
		{
			action: {
				id: 'toggle-terminal',
				label: 'Toggle Terminal',
				shortcut: desktopShortcuts.toggleTerminal.display,
				enabled: isDesktop() && isColocated && canManageSession,
				onSelect: () => input.toggleTaskTerminal(),
			},
			icon: lucideIcon('Terminal', Terminal),
		},
		{
			action: {
				id: 'bypass-permissions',
				label: session?.permissions_mode === 'bypass' ? 'Disable Bypass Permissions' : 'Bypass Permissions',
				shortcut: sessionShortcuts.bypass.display,
				enabled: canSendPrompt,
				onSelect: input.handleBypassPermissions,
			},
			icon: lucideIcon('ShieldOff', ShieldOff),
		},
		{
			action: {
				id: 'auto-accept-edits',
				label: session?.permissions_mode === 'accept_edits' ? 'Disable Auto-Accept Edits' : 'Auto-Accept Edits',
				shortcut: sessionShortcuts.autoAccept.display,
				enabled: canSendPrompt,
				onSelect: input.handleAutoAcceptToggle,
			},
			icon: PaletteIcon.Text({ text: '⏵⏵' }),
		},
		{
			action: {
				id: 'fork-session',
				label: 'Fork Session',
				shortcut: sessionShortcuts.fork.display,
				enabled: canManageSession && fork.userMessageCount >= 2 && !fork.isForkMode,
				onSelect: fork.handleEnterForkMode,
			},
			icon: lucideIcon('Split', Split),
		},
		{
			action: {
				id: 'copy-coding-agent-session-id',
				label: 'Copy Coding Agent Session ID',
				enabled: Boolean(codingAgentSessionId),
				onSelect: () => {
					if (!codingAgentSessionId) {
						return
					}
					void copyToClipboard(codingAgentSessionId)
					toast.success('Coding agent session ID copied to clipboard')
				},
			},
			icon: lucideIcon('Clipboard', Clipboard),
		},
		{
			action: {
				id: 'copy-session-url',
				label: 'Copy Session URL',
				shortcut: sessionShortcuts.copyPrimaryUrl.display,
				enabled: Boolean(sessionId),
				onSelect: () => {
					if (!sessionId) {
						return
					}
					void copySessionDeepLink(sessionId)
				},
			},
			icon: lucideIcon('Link', LinkIcon),
		},
		{
			action: {
				id: 'copy-task-url',
				label: 'Copy Task URL',
				enabled: Boolean(taskId),
				onSelect: () => {
					if (!taskId) {
						return
					}
					void copyTaskDeepLink(taskId)
				},
			},
			icon: lucideIcon('Link', LinkIcon),
		},
		{
			action: {
				id: 'attach-file',
				label: 'Attach File',
				shortcut: sessionShortcuts.attachFile.display,
				enabled: canSendPrompt,
				onSelect: attachFile,
			},
			icon: lucideIcon('FolderOpen', FolderOpen),
		},
		{
			action: {
				id: 'auto-advance',
				label: isAutoAdvanceEnabled
					? `Disable Auto-Advance to ${autoAdvanceConfig.nextStepName}`
					: `Auto-Advance to ${autoAdvanceConfig.nextStepName}`,
				shortcut: sessionShortcuts.autoAdvance.display,
				enabled: autoAdvanceConfig.show && canManageSession,
				onSelect: autoAdvance.handleAutoAdvanceToggle,
			},
			icon: lucideIcon('SkipForward', SkipForward),
		},
		// Reuses the session-detail archive handler wired to the `e` hotkey so palette behavior (PTY cleanup, undo toast,
		// post-archive navigation) stays identical to `e`.
		{
			action: {
				id: 'archive-session',
				label: 'Archive Session',
				shortcut: keybindingDisplays.archive,
				enabled: canManageSession,
				onSelect: input.onArchiveSession,
			},
			icon: lucideIcon('Archive', Archive),
		},
		// Mirrors the Ctrl+C hotkey, but only enabled while the session is actually interruptible: the hotkey shows
		// warning toasts for other states instead.
		{
			action: {
				id: 'interrupt-session',
				label: 'Interrupt Session',
				shortcut: sessionShortcuts.interrupt.display,
				enabled: canSendPrompt && canInterrupt(session?.status),
				onSelect: () => void input.handleInterrupt(),
			},
			icon: lucideIcon('CircleStop', CircleStop),
		},
		{
			action: {
				id: 'proceed-to-next-step',
				label: 'Proceed to Next Step',
				shortcut: sessionShortcuts.proceedNext.display,
				enabled:
					canSendPrompt &&
					!isAutoAdvanceEnabled &&
					(Boolean(siblingSessionId) || Boolean(lastNextStepEventId && lastNextStepSuggestion)),
				onSelect: () => proceedToNextStep(nextStep),
			},
			icon: lucideIcon('StepForward', StepForward),
		},
		{
			action: {
				id: 'iterate-in-new-session',
				label: 'Iterate in New Session',
				shortcut: sessionShortcuts.iterate.display,
				enabled: canIterate(input),
				onSelect: autoAdvance.handleIterateInNewSession,
			},
			icon: lucideIcon('IterationCw', IterationCw),
		},
		{
			action: {
				id: 'switch-model',
				label: 'Switch Model',
				shortcut: sessionShortcuts.switchModel.display,
				enabled: canSendPrompt && isReadyForInput,
				onSelect: input.onToggleModelSelector,
			},
			icon: lucideIcon('Cpu', Cpu),
		},
		// Opens the same lightweight assignment dialog as the shift+T hotkey.
		{
			action: {
				id: 'add-session-to-task',
				label: 'Change task',
				shortcut: sessionShortcuts.addToTask.display,
				enabled: canManageSession && Boolean(session),
				onSelect: input.onOpenTaskAssignment,
			},
			icon: lucideIcon('FolderPlus', FolderPlus),
		},
		{
			action: {
				id: 'copy-working-directory',
				label: 'Copy Working Directory',
				enabled: Boolean(workingDirectory),
				onSelect: () => {
					if (!workingDirectory) {
						return
					}
					void copyToClipboard(workingDirectory)
					toast.success('Working directory copied to clipboard')
				},
			},
			icon: lucideIcon('Folder', Folder),
		},
		{
			action: {
				id: 'open-working-directory-in-editor',
				label: 'Open Working Directory in Editor',
				shortcut: desktopShortcuts.openEditor.display,
				enabled: isDesktop() && isColocated && Boolean(workingDirectory),
				onSelect: () => {
					if (!workingDirectory) {
						return
					}
					openWorkingDirectoryInEditor(workingDirectory)
				},
			},
			icon: lucideIcon('FolderOpen', FolderOpen),
		},
		{
			action: {
				id: 'toggle-diff-view',
				label: input.diffStyle === 'split' ? 'Switch to Unified Diff View' : 'Switch to Split Diff View',
				shortcut: sessionShortcuts.toggleDiff.display,
				onSelect: toggleDiffStyle,
			},
			icon:
				input.diffStyle === 'split'
					? lucideIcon('SquareSplitVertical', SquareSplitVertical)
					: lucideIcon('SquareSplitHorizontal', SquareSplitHorizontal),
		},
	]
}

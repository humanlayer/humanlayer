import { Subscription } from '@effect/ui'
import type { NextStepSuggestion } from '@humanlayer/db/zodschemas/next-step'
import { parseSuggestions } from '@humanlayer/db/zodschemas/permission-update'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { isPreviewableFile } from '@humanlayer/ui/lib/file-types'
import { Data, Effect, Queue, Stream } from 'effect'
import { toast } from 'sonner'

import { focusMainAndReleaseSpatialDomFocus } from '@/components/keyboard-focus-transfer'
import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import { navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import type { SessionDetailSession } from '@/hooks/session-detail/useSessionDetailData.ui'
import type { lastNextStepSuggestionOf } from '@/hooks/session-detail/useSessionNextStep.ui'
import { useApprovalStore } from '@/hooks/stores/approvalStore'
import { useArtifactViewerStore } from '@/hooks/stores/artifactViewerStore'
import { useDismissedNextStepStore } from '@/hooks/stores/dismissedNextStepStore'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { approve, approveWithSuggestions } from '@/hooks/useApprovalActions.ui'
import { hotkeysCatalog } from '@/hotkeysCatalog'
import { getContextWarningThreshold } from '@/lib/context-warning'
import { openWorkingDirectoryInEditor } from '@/lib/file-opener'
import { isDesktop } from '@/lib/utils'
import { copySessionDeepLink } from '@/utils/sharing-links'

// `useSessionHotkeys(...)` as two pieces, for the session-detail owner.
//
// 1. `sessionHotkeySubscriptions(state, toMessage)`: spread its result into the owner's `subscriptions`. One keyed
//    Subscription per hotkey, declared only while that hotkey's `enabled` held; it delivers a `SessionHotkeyPress`.
//      subscriptions: ({ model }) => [...sessionHotkeySubscriptions(stateOf(model), (press) => Message.PressedHotkey({ press })), ...]
//    `state` is plain data the owner has in its Model or props (the groups the hook took are the owner's own state now):
//    `isEditorFocused` is the stored flag OR `editableFocusStream()` (`useEditableFocus`), `isDenying` is
//    `denyingApproval !== null` (`zustandStream(useApprovalStore, ...)`), `from` below is `searchParamStream('from')`.
//    The archive hotkey stays with `useArchiveHotkey.ui.ts`: use `sessionArchiveHotkeyOptions` and
//    `sessionArchiveHotkeyEnabled` for its options and `enabled`.
// 2. `sessionHotkeyEffect(press, context)`: a Command body for the press. It reads the focus, approval, settings and
//    dismissed-next-step stores itself (as the hook's callbacks did through `getState()`), so `context` holds only what
//    the owner has. The owner flips its own Model fields for `model-selector` (toggle `isModelSelectorOpen`) and
//    `task-assignment` (open the task assignment dialog) in `update`; the effect does nothing for those two.

export type SessionHotkeyName =
	| 'approve'
	| 'approve-with-suggestions'
	| 'deny'
	| 'yank'
	| 'escape'
	| 'bypass-permissions'
	| 'auto-accept'
	| 'auto-advance'
	| 'new-session'
	| 'new-task'
	| 'task-assignment'
	| 'enter'
	| 'model-selector'
	| 'copy-session-link'
	| 'attach-file'
	| 'toggle-diff'
	| 'open-in-editor'
	| 'interrupt'
	| 'proceed-next-step'
	| 'iterate'
	| 'close-artifact'
	| 'close-artifact-shift'
	| 'fullscreen-artifact'
	| 'toggle-terminal'

export type SessionHotkeyPress =
	| { readonly name: SessionHotkeyName }
	// Enter pressed while the right pane owned focus: the hook decided after a microtask, once the event had settled.
	| { readonly name: 'enter-from-right-pane'; readonly targetDocument: Document }

export interface SessionHotkeyState {
	readonly session: SessionDetailSession | undefined
	readonly canResolveApproval: boolean
	readonly canManageSession: boolean
	readonly canSendPrompt: boolean
	readonly isModalOpen: boolean
	readonly isEditorFocused: boolean
	readonly isReadyForInput: boolean
	readonly isColocated: boolean
	readonly isDenying: boolean
	readonly bypassDialogOpen: boolean
	readonly isAutoAdvanceEnabled: boolean
	readonly showAutoAdvance: boolean
	// `!!iterateSlashCommand`.
	readonly hasIterateSlashCommand: boolean
	// `!!selectedArtifactId`.
	readonly hasSelectedArtifact: boolean
}

export interface SessionHotkeyContext {
	readonly session: SessionDetailSession | undefined
	readonly events: ReadonlyArray<ConversationEvent>
	// The `from` search param of the session route.
	readonly from: string | undefined
	readonly isEditorFocused: boolean
	readonly isColocated: boolean
	readonly canManageSession: boolean
	readonly editor: { readonly focus: () => void; readonly blur: () => void }
	readonly selectedArtifact: { readonly file_name?: string | null } | null | undefined
	readonly oldestPendingApprovalEventId: string | null | undefined
	readonly oldestPendingApprovalInViewport: boolean
	readonly siblingSessionId: string | null | undefined
	readonly lastNextStepEventId: string | null | undefined
	readonly lastNextStepEventInViewport: boolean
	readonly lastNextStepSuggestion: ReturnType<typeof lastNextStepSuggestionOf>
	readonly setFocusedEventId: (id: string, source: 'mouse' | 'keyboard') => void
	readonly scrollToPendingApprovalEvent: (eventId: string) => void
	readonly scrollToNextStepEvent: (eventId: string) => void
	readonly handleNavigateToSibling: () => void
	readonly handleRowProceedToNextStep: (eventId: string, suggestion: NextStepSuggestion) => void
	readonly handleBypassPermissions: () => void
	readonly handleAutoAcceptToggle: () => void
	readonly handleAutoAdvanceToggle: () => void
	readonly handleIterateInNewSession: () => void
	readonly handleInterrupt: () => void | Promise<void>
	readonly handleArtifactPanelClose: () => void
	readonly openFullscreenModal: () => void
	readonly toggleFullscreen: () => void
	readonly toggleTaskTerminal: () => void
}

const SESSION_SCOPES = [HOTKEY_SCOPES.SESSION_DETAIL, HOTKEY_SCOPES.ARTIFACT_PANEL]
const ARTIFACT_SCOPES = [
	HOTKEY_SCOPES.SESSION_DETAIL,
	HOTKEY_SCOPES.ARTIFACT_PANEL,
	HOTKEY_SCOPES.ARTIFACT_V2_PANEL_REVIEW,
]

const TRANSITIONAL_STATUSES = ['launching', 'interrupt_requested', 'waiting_for_agent', 'resuming']

const MAIN_AREA = FOCUSED_AREAS.MAIN

export const sessionArchiveHotkeyOptions = { scopes: SESSION_SCOPES, area: MAIN_AREA } as const

export const sessionArchiveHotkeyEnabled = (state: SessionHotkeyState): boolean =>
	state.canManageSession && !state.isModalOpen && !state.isEditorFocused

// Enter: the hook branched on the focused area when the key went down.
type EnterPress =
	| { readonly name: 'enter' }
	| { readonly name: 'enter-from-right-pane'; readonly targetDocument: Document }

const enterHotkeyStream = (): Stream.Stream<EnterPress> =>
	Stream.callback<EnterPress>((queue) => {
		const options = {
			scopes: SESSION_SCOPES,
			area: [FOCUSED_AREAS.MAIN, FOCUSED_AREAS.RIGHT_PANE],
			enableOnContentEditable: false,
			enableOnFormTags: false,
			// Decided per key event, as the hook's callback did: preventDefault and the press come from here.
			preventDefault: (event: KeyboardEvent) => {
				if (useFocusStore.getState().focusedArea !== FOCUSED_AREAS.RIGHT_PANE) {
					Queue.offerUnsafe(queue, { name: 'enter' })
					return true
				}
				queueMicrotask(() => {
					const originatedInFileTree = event
						.composedPath()
						.some((target) => target instanceof HTMLElement && target.tagName === 'FILE-TREE-CONTAINER')
					if (
						event.defaultPrevented ||
						originatedInFileTree ||
						useArtifactViewerStore.getState().selectedArtifactId
					) {
						return
					}
					event.preventDefault()
					Queue.offerUnsafe(queue, {
						name: 'enter-from-right-pane',
						targetDocument: event.view?.document ?? document,
					})
				})
				return false
			},
		}
		return appHotkeyStream('enter', options).pipe(Stream.runDrain, Effect.forkScoped, Effect.asVoid)
	})

const presses = (name: SessionHotkeyName) => Stream.map((): SessionHotkeyPress => ({ name }))

const isIterateEnabled = (state: SessionHotkeyState): boolean => {
	const { session } = state
	return (
		state.hasIterateSlashCommand &&
		session?.context_window_tokens != null &&
		session.context_window_tokens >= getContextWarningThreshold(session?.provider, session?.model) &&
		session?.status !== 'running' &&
		!TRANSITIONAL_STATUSES.includes(session?.status ?? '')
	)
}

const shortcuts = hotkeysCatalog.sessionDetail.shortcuts

// Every hotkey the hook registered except the archive one, each only while its `enabled` held.
export const sessionHotkeySubscriptions = <Msg>(
	state: SessionHotkeyState,
	toMessage: (press: SessionHotkeyPress) => Msg,
): ReadonlyArray<Subscription.Subscription<Msg> | false> => {
	const { session, isModalOpen, isEditorFocused, canSendPrompt, canManageSession, bypassDialogOpen } = state
	const subscribe = (name: string, stream: Stream.Stream<SessionHotkeyPress>) =>
		Subscription.make(`session-hotkey:${name}`, stream.pipe(Stream.map(toMessage)))
	const approvalEnabled = state.canResolveApproval && !isModalOpen
	const bypassEnabled = canSendPrompt && !isModalOpen && !bypassDialogOpen
	const anywhere = { enableOnFormTags: true, enableOnContentEditable: true } as const
	return [
		approvalEnabled &&
			subscribe(
				'approve',
				appHotkeyStream('a', { scopes: SESSION_SCOPES, area: MAIN_AREA }).pipe(presses('approve')),
			),
		approvalEnabled &&
			subscribe(
				'approve-with-suggestions',
				appHotkeyStream('l', { scopes: SESSION_SCOPES, area: MAIN_AREA }).pipe(
					presses('approve-with-suggestions'),
				),
			),
		approvalEnabled &&
			subscribe('deny', appHotkeyStream('d', { scopes: SESSION_SCOPES, area: MAIN_AREA }).pipe(presses('deny'))),
		!isModalOpen &&
			!isEditorFocused &&
			subscribe('yank', appHotkeyStream('y', { scopes: SESSION_SCOPES }).pipe(presses('yank'))),
		!isModalOpen &&
			subscribe(
				'escape',
				appHotkeyStream('Escape', { scopes: SESSION_SCOPES, enableOnFormTags: true }).pipe(presses('escape')),
			),
		bypassEnabled &&
			subscribe(
				'bypass-permissions',
				appHotkeyStream('alt+y', { scopes: SESSION_SCOPES, preventDefault: true, ...anywhere }).pipe(
					presses('bypass-permissions'),
				),
			),
		bypassEnabled &&
			subscribe(
				'auto-accept',
				appHotkeyStream('alt+a', { scopes: SESSION_SCOPES, preventDefault: true, ...anywhere }).pipe(
					presses('auto-accept'),
				),
			),
		canManageSession &&
			state.showAutoAdvance &&
			!isModalOpen &&
			!bypassDialogOpen &&
			subscribe(
				'auto-advance',
				appHotkeyStream('alt+shift+a', { scopes: SESSION_SCOPES, preventDefault: true, ...anywhere }).pipe(
					presses('auto-advance'),
				),
			),
		!isModalOpen &&
			subscribe(
				'new-session',
				appHotkeyStream('c', { scopes: SESSION_SCOPES, area: MAIN_AREA, enableOnFormTags: false }).pipe(
					presses('new-session'),
				),
			),
		!isModalOpen &&
			!isEditorFocused &&
			!state.isDenying &&
			subscribe(
				'new-task',
				appHotkeyStream('t', {
					scopes: SESSION_SCOPES,
					preventDefault: true,
					stopPropagation: true,
					enableOnFormTags: false,
				}).pipe(presses('new-task')),
			),
		canManageSession &&
			!isModalOpen &&
			Boolean(session) &&
			subscribe(
				'task-assignment',
				appHotkeyStream('shift+t', {
					scopes: SESSION_SCOPES,
					preventDefault: true,
					enableOnFormTags: false,
				}).pipe(presses('task-assignment')),
			),
		canSendPrompt && !isEditorFocused && !isModalOpen && subscribe('enter', enterHotkeyStream()),
		canSendPrompt &&
			state.isReadyForInput &&
			!isModalOpen &&
			subscribe(
				'model-selector',
				appHotkeyStream('shift+m', {
					scopes: SESSION_SCOPES,
					preventDefault: true,
					enableOnFormTags: false,
					enableOnContentEditable: false,
				}).pipe(presses('model-selector')),
			),
		Boolean(session?.id) &&
			!isModalOpen &&
			subscribe(
				'copy-session-link',
				appHotkeyStream(shortcuts.copyPrimaryUrl.reactHotkeys, {
					scopes: SESSION_SCOPES,
					preventDefault: true,
					enableOnFormTags: false,
				}).pipe(presses('copy-session-link')),
			),
		canSendPrompt &&
			!isModalOpen &&
			subscribe(
				'attach-file',
				appHotkeyStream(shortcuts.attachFile.reactHotkeys, {
					scopes: SESSION_SCOPES,
					preventDefault: true,
					...anywhere,
				}).pipe(presses('attach-file')),
			),
		!isModalOpen &&
			!isEditorFocused &&
			subscribe(
				'toggle-diff',
				appHotkeyStream(shortcuts.toggleDiff.reactHotkeys, {
					scopes: SESSION_SCOPES,
					preventDefault: true,
					enableOnFormTags: false,
				}).pipe(presses('toggle-diff')),
			),
		isDesktop() &&
			state.isColocated &&
			!!session?.working_directory &&
			subscribe(
				'open-in-editor',
				appHotkeyStream('mod+shift+o', { scopes: SESSION_SCOPES, preventDefault: true, ...anywhere }).pipe(
					presses('open-in-editor'),
				),
			),
		canSendPrompt &&
			!isModalOpen &&
			subscribe(
				'interrupt',
				appHotkeyStream('ctrl+c, ctrl+x', { scopes: SESSION_SCOPES, preventDefault: true, ...anywhere }).pipe(
					presses('interrupt'),
				),
			),
		canSendPrompt &&
			!isModalOpen &&
			!state.isAutoAdvanceEnabled &&
			subscribe(
				'proceed-next-step',
				appHotkeyStream('mod+shift+enter', { scopes: SESSION_SCOPES, preventDefault: true, ...anywhere }).pipe(
					presses('proceed-next-step'),
				),
			),
		isIterateEnabled(state) &&
			subscribe(
				'iterate',
				appHotkeyStream('alt+enter', { scopes: SESSION_SCOPES, preventDefault: true, ...anywhere }).pipe(
					presses('iterate'),
				),
			),
		state.hasSelectedArtifact &&
			!isModalOpen &&
			subscribe(
				'close-artifact',
				appHotkeyStream('s', { scopes: ARTIFACT_SCOPES, preventDefault: true }).pipe(presses('close-artifact')),
			),
		state.hasSelectedArtifact &&
			!isModalOpen &&
			subscribe(
				'close-artifact-shift',
				appHotkeyStream('shift+s', { scopes: ARTIFACT_SCOPES, preventDefault: true }).pipe(
					presses('close-artifact-shift'),
				),
			),
		// The panel review scope is in: the V2 viewer's target boundary shadows the panel scopes whenever a block is focused.
		state.hasSelectedArtifact &&
			!isModalOpen &&
			subscribe(
				'fullscreen-artifact',
				appHotkeyStream('f', { scopes: ARTIFACT_SCOPES, preventDefault: true, stopPropagation: true }).pipe(
					presses('fullscreen-artifact'),
				),
			),
		!!session &&
			canManageSession &&
			subscribe(
				'toggle-terminal',
				appHotkeyStream('mod+j', { scopes: SESSION_SCOPES, preventDefault: true, ...anywhere }).pipe(
					presses('toggle-terminal'),
				),
			),
	]
}

// Reads focus through the store: a subscription would re-render the owner on every j/k.
const focusedPendingApprovalOf = (events: ReadonlyArray<ConversationEvent>): ConversationEvent | null => {
	const focusedEventId = useFocusStore.getState().focusedEventId
	if (focusedEventId == null) {
		return null
	}
	const focusedEvent = events.find((event) => event.id === focusedEventId)
	if (focusedEvent?.approvalStatus === 'pending' && focusedEvent.approvalId) {
		return focusedEvent
	}
	return null
}

class SessionLinkCopyError extends Data.TaggedError('SessionLinkCopyError')<{ readonly cause: unknown }> {}

const copyText = (text: string): Effect.Effect<void> =>
	Effect.tryPromise({
		try: () => navigator.clipboard.writeText(text),
		catch: (cause) => new SessionLinkCopyError({ cause }),
	}).pipe(Effect.ignore)

const toastAfterCopy = (text: string, message: string): Effect.Effect<void> =>
	copyText(text).pipe(
		Effect.andThen(
			Effect.sync(() => {
				toast.success(message)
			}),
		),
	)

const bashCommandOf = (toolInputJson: string | null | undefined): { ok: boolean; command?: string | undefined } => {
	try {
		// SAFETY: a Bash tool call's input is `{ command?: string }`, as the hook cast it.
		const toolInput = JSON.parse(toolInputJson || '{}') as { command?: string }
		return { ok: true, command: toolInput.command }
	} catch {
		return { ok: false }
	}
}

const ignoringFailure = <E>(effect: Effect.Effect<void, E>): Effect.Effect<void> => effect.pipe(Effect.ignore)

const approveHotkey = (context: SessionHotkeyContext): Effect.Effect<void> =>
	Effect.suspend(() => {
		const focusedApproval = focusedPendingApprovalOf(context.events)
		if (focusedApproval?.approvalId) {
			return ignoringFailure(approve(focusedApproval.approvalId))
		}
		const oldestId = context.oldestPendingApprovalEventId
		if (!oldestId) {
			return Effect.void
		}
		return Effect.sync(() => {
			if (!context.oldestPendingApprovalInViewport) {
				context.scrollToPendingApprovalEvent(oldestId)
				return
			}
			context.setFocusedEventId(oldestId, 'keyboard')
		})
	})

const approveWithSuggestionsHotkey = (context: SessionHotkeyContext): Effect.Effect<void> =>
	Effect.suspend(() => {
		const focusedApproval = focusedPendingApprovalOf(context.events)
		if (!focusedApproval?.approvalId) {
			return Effect.void
		}
		const approvable = (parseSuggestions(focusedApproval.suggestions) ?? []).filter(
			(suggestion) => suggestion.type !== 'setMode',
		)
		if (approvable.length === 0) {
			return Effect.void
		}
		return ignoringFailure(approveWithSuggestions(focusedApproval.approvalId, approvable))
	})

const denyHotkey = (context: SessionHotkeyContext): Effect.Effect<void> =>
	Effect.sync(() => {
		const focusedApproval = focusedPendingApprovalOf(context.events)
		if (focusedApproval?.approvalId) {
			useApprovalStore.getState().startDeny(focusedApproval.approvalId, focusedApproval.toolName || 'Unknown')
			return
		}
		const oldestId = context.oldestPendingApprovalEventId
		if (!oldestId) {
			return
		}
		if (context.session?.status === 'needs_approval') {
			if (!context.oldestPendingApprovalInViewport) {
				context.scrollToPendingApprovalEvent(oldestId)
			} else {
				context.setFocusedEventId(oldestId, 'keyboard')
			}
			return
		}
		const oldest = context.events.find((event) => event.id === oldestId)
		if (oldest?.approvalId) {
			useApprovalStore.getState().startDeny(oldest.approvalId, oldest.toolName || 'Unknown')
		}
	})

const yankHotkey = (events: ReadonlyArray<ConversationEvent>): Effect.Effect<void> =>
	Effect.suspend(() => {
		const focusedEventId = useFocusStore.getState().focusedEventId
		if (focusedEventId == null) {
			return Effect.void
		}
		const event = events.find((candidate) => candidate.id === focusedEventId)
		if (!event) {
			return Effect.void
		}
		if (event.eventType === 'message' && (event.role === 'user' || event.role === 'assistant')) {
			return event.content ? toastAfterCopy(event.content, 'Copied to clipboard') : Effect.void
		}
		if (event.eventType === 'tool_call' && event.toolName === 'Bash') {
			const parsed = bashCommandOf(event.toolInputJson)
			if (!parsed.ok) {
				return Effect.sync(() => {
					toast.error('Failed to parse command')
				})
			}
			return parsed.command ? toastAfterCopy(parsed.command, 'Copied command to clipboard') : Effect.void
		}
		return Effect.sync(() => {
			toast.warning('Cannot copy this content')
		})
	})

// Escape cancels transient state, recovers spatial ownership, then navigates back.
const escapeHotkey = (context: SessionHotkeyContext): Effect.Effect<void> =>
	Effect.suspend(() => {
		const { denyingApproval, cancelDeny } = useApprovalStore.getState()
		// Two steps out of denying: blur the editor first, then cancel the deny.
		if (denyingApproval && context.isEditorFocused) {
			return Effect.sync(() => {
				context.editor.blur()
			})
		}
		if (denyingApproval) {
			return Effect.sync(cancelDeny)
		}
		if (useFocusStore.getState().focusedArea !== FOCUSED_AREAS.MAIN) {
			return Effect.sync(() => {
				focusMainAndReleaseSpatialDomFocus()
			})
		}
		const activeEl = document.activeElement
		if (activeEl && activeEl !== document.body && activeEl instanceof HTMLElement) {
			return Effect.sync(() => {
				activeEl.blur()
				focusMainAndReleaseSpatialDomFocus()
			})
		}
		const { from, session } = context
		if (from === 'archive-sessions') {
			return navigate({ to: '/archive/sessions' })
		}
		if (session?.task_id) {
			if (from === 'archive-tasks') {
				return Effect.sync(() => {
					window.history.back()
				})
			}
			return navigate({ to: '/tasks/$taskId', params: { taskId: session.task_id } })
		}
		return navigate({ to: '/sessions', search: { tab: 'sessions' } })
	})

const interruptHotkey = (context: SessionHotkeyContext): Effect.Effect<void> =>
	Effect.sync(() => {
		const status = context.session?.status
		if (status === 'running' || status === 'needs_approval') {
			void context.handleInterrupt()
		} else if (TRANSITIONAL_STATUSES.includes(status ?? '')) {
			toast.warning('Session cannot be interrupted yet', {
				description: 'The session is currently transitioning. Please wait a moment.',
			})
		} else {
			toast.warning('Unable to interrupt session', {
				description: 'Only running sessions can be interrupted.',
			})
		}
	})

// Two-step: out of the viewport, scroll to the row; in it, open the draft launcher for the suggestion and dismiss it.
const proceedNextStepHotkey = (context: SessionHotkeyContext): Effect.Effect<void> =>
	Effect.sync(() => {
		if (context.siblingSessionId) {
			context.handleNavigateToSibling()
			return
		}
		const { lastNextStepEventId, lastNextStepSuggestion } = context
		if (!lastNextStepEventId || !lastNextStepSuggestion) {
			return
		}
		if (context.lastNextStepEventInViewport) {
			context.handleRowProceedToNextStep(lastNextStepEventId, lastNextStepSuggestion)
			useDismissedNextStepStore.getState().dismiss(lastNextStepEventId)
		} else {
			context.scrollToNextStepEvent(lastNextStepEventId)
		}
	})

const fullscreenArtifactHotkey = (context: SessionHotkeyContext): Effect.Effect<void> =>
	Effect.sync(() => {
		if (context.selectedArtifact && isPreviewableFile(context.selectedArtifact.file_name ?? '')) {
			context.openFullscreenModal()
		} else {
			context.toggleFullscreen()
		}
	})

const enterFromRightPane = (context: SessionHotkeyContext, targetDocument: Document): Effect.Effect<void> =>
	Effect.sync(() => {
		focusMainAndReleaseSpatialDomFocus(targetDocument)
		context.editor.focus()
	})

// The body of the hook's callback for each press.
export const sessionHotkeyEffect = (press: SessionHotkeyPress, context: SessionHotkeyContext): Effect.Effect<void> => {
	if (press.name === 'enter-from-right-pane') {
		return enterFromRightPane(context, press.targetDocument)
	}
	switch (press.name) {
		case 'approve':
			return approveHotkey(context)
		case 'approve-with-suggestions':
			return approveWithSuggestionsHotkey(context)
		case 'deny':
			return denyHotkey(context)
		case 'yank':
			return yankHotkey(context.events)
		case 'escape':
			return escapeHotkey(context)
		case 'bypass-permissions':
			return Effect.sync(context.handleBypassPermissions)
		case 'auto-accept':
			return Effect.sync(context.handleAutoAcceptToggle)
		case 'auto-advance':
			return Effect.sync(context.handleAutoAdvanceToggle)
		case 'new-session':
			return navigate({
				to: '/sessions/draft',
				search: context.session?.task_id ? { taskId: context.session.task_id } : undefined,
			})
		case 'new-task':
			return navigate({ to: '/tasks/new' })
		case 'enter':
			return Effect.sync(() => {
				context.editor.focus()
			})
		case 'copy-session-link': {
			const sessionId = context.session?.id
			return sessionId
				? ignoringFailure(
						Effect.tryPromise({
							try: () => copySessionDeepLink(sessionId),
							catch: (cause) => new SessionLinkCopyError({ cause }),
						}),
					)
				: Effect.void
		}
		case 'attach-file':
			return Effect.sync(() => {
				document.querySelector<HTMLInputElement>('input[type="file"][multiple]')?.click()
			})
		case 'toggle-diff':
			return Effect.sync(() => {
				const settings = useSettingsStore.getState()
				settings.setDiffStyle(settings.diffStyle === 'split' ? 'unified' : 'split')
			})
		case 'open-in-editor':
			return Effect.sync(() => {
				const workingDirectory = context.session?.working_directory
				if (isDesktop() && context.isColocated && workingDirectory) {
					openWorkingDirectoryInEditor(workingDirectory)
				}
			})
		case 'interrupt':
			return interruptHotkey(context)
		case 'proceed-next-step':
			return proceedNextStepHotkey(context)
		case 'iterate':
			return Effect.sync(context.handleIterateInNewSession)
		case 'close-artifact':
		case 'close-artifact-shift':
			return Effect.sync(context.handleArtifactPanelClose)
		case 'fullscreen-artifact':
			return fullscreenArtifactHotkey(context)
		case 'toggle-terminal':
			return Effect.sync(() => {
				if (isDesktop() && context.isColocated && context.canManageSession) {
					context.toggleTaskTerminal()
				}
			})
		// The owner flips these in its Model.
		case 'task-assignment':
		case 'model-selector':
			return Effect.void
	}
}

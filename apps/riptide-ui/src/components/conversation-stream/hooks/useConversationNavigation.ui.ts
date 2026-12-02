import type { AgentEventGroup, ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import { appHotkeyStream } from '@/effect-ui/hotkeys.ui'
import type { HotkeyScope } from '@/hooks/hotkeys/scopes'
import { useExpansionStore } from '@/hooks/stores/expansionStore'
import { useFocusStore } from '@/hooks/stores/focusStore'
import { recordSendScrollDiagnostic } from '@/lib/send-scroll-diagnostics'

import type { VisibleNavigationItem } from '../WiredConversationStream.ui'

// `useConversationNavigationController`, `useConversationNavigationHotkeys` and `useConversationNavigation` as plain
// values. The hook's refs are plain `{ current }` objects the owner keeps in its Model (`opaque`): the scroll
// state, the virtualizer, the visible index and the visible items. The commands are plain functions: call them inside
// a Command's `Effect.sync`, never in `update` or `view`.
//
//   const navigation = makeConversationNavigationController(input, state)   // in a Command, per run, as the hook per render
//   Subscription.make('conversation-scroll', conversationNavigationScrollStream({ state, virtualizerRef, visibleEventIndexRef }))
//   !disabled && Subscription.make('conversation-keys', conversationNavigationHotkeyStream({ scopes }).pipe(Stream.map(PressedNavigation)))
//   ... then in the Command: runConversationNavigationAction(navigation, action)
//

/** Reads the expanded-agent set at call time. */
export const readExpandedAgentsFromStore = () => useExpansionStore.getState().expandedAgents

// What `scrollBlockRef` and `rootEventsRef` held: one per owner, shared by every controller made for it.
export interface ConversationNavigationState {
	scrollBlock: 'nearest' | 'start'
	rootEvents: readonly ConversationEvent[]
}

export const makeConversationNavigationState = (
	rootEvents: readonly ConversationEvent[],
): ConversationNavigationState => ({ scrollBlock: 'nearest', rootEvents })

export interface ConversationNavigationVirtualizer {
	scrollToIndex: (index: number, options: { align: 'start' | 'end' | 'auto' }) => void
	getTotalSize: () => number
	readonly scrollElement: Element | null
}

export interface ConversationNavigationInput {
	events: readonly ConversationEvent[]
	/** The same filtered top-level events array that the virtualizer renders. */
	rootEvents: readonly ConversationEvent[]
	agentGroups: ReadonlyMap<string, AgentEventGroup>
	/** Reads the expanded-agent set at call time. */
	getExpandedAgents: () => ReadonlySet<string>
	onToggleAgentGroup: (taskId: string) => void
	onRequestModal?: ((event: ConversationEvent, result?: ConversationEvent) => void) | undefined
	onOpenFile?: ((filePath: string) => void) | undefined
	toolResultsByKey: Readonly<Partial<Record<string, ConversationEvent>>>
	/** Called when keyboard navigation starts, to suppress mouse events during scroll */
	startKeyboardNavigation?: (() => void) | undefined
	virtualizerRef?: { readonly current: ConversationNavigationVirtualizer | null } | undefined
	visibleItemsRef?: { readonly current: readonly VisibleNavigationItem[] } | undefined
}

export const makeConversationNavigationController = (
	input: ConversationNavigationInput,
	state: ConversationNavigationState,
) => {
	const {
		events,
		rootEvents,
		agentGroups,
		getExpandedAgents,
		onToggleAgentGroup,
		onRequestModal,
		onOpenFile,
		toolResultsByKey,
		startKeyboardNavigation,
		virtualizerRef,
		visibleItemsRef,
	} = input
	// The hook mirrored `rootEvents` into a ref on every render, for the scroll listener.
	state.rootEvents = rootEvents

	const setFocusedEventId = (id: string | null, source: 'mouse' | 'keyboard') => {
		useFocusStore.getState().setFocusedEventId(id, source)
	}

	const focusEvent = (id: string, block: 'nearest' | 'start' = 'nearest') => {
		startKeyboardNavigation?.()
		state.scrollBlock = block
		setFocusedEventId(id, 'keyboard')
	}

	// Called inside the handlers, as the hook did: the visible rows are only current at call time.
	const buildNavigableItems = (): readonly VisibleNavigationItem[] => {
		if (visibleItemsRef?.current.length) {
			return visibleItemsRef.current
		}

		const expandedAgents = getExpandedAgents()
		const navigableRootEvents = events.filter((e) => !e.parentToolUseId && e.eventType !== 'tool_result')

		const expandedSubItems = (
			agentGroup: AgentEventGroup,
			parentToolId: string | undefined,
		): VisibleNavigationItem[] =>
			agentGroup.subAgentEvents
				.filter((subEvent) => subEvent.eventType !== 'tool_result')
				.map((subEvent): VisibleNavigationItem => ({ id: subEvent.id, type: 'subevent', parentToolId }))

		return navigableRootEvents.flatMap((event): VisibleNavigationItem[] => {
			const toolId = event.toolId
			const agentGroup = toolId ? agentGroups.get(toolId) : undefined

			if (!agentGroup || !toolId) {
				return [{ id: event.id, type: 'event' }]
			}

			const agentGroupItem: VisibleNavigationItem = { id: event.id, type: 'agentgroup', toolId }
			const isExpanded = expandedAgents.has(toolId)

			return isExpanded ? [agentGroupItem, ...expandedSubItems(agentGroup, toolId)] : [agentGroupItem]
		})
	}

	// J - next
	const focusNext = () => {
		const navigableItems = buildNavigableItems()
		if (navigableItems.length === 0) {
			return
		}

		startKeyboardNavigation?.()
		const focusedEventId = useFocusStore.getState().focusedEventId
		const currentIndex =
			focusedEventId !== null ? navigableItems.findIndex((item) => item.id === focusedEventId) : -1

		let targetIndex: number
		if (currentIndex === -1) {
			targetIndex = 0
		} else if (currentIndex < navigableItems.length - 1) {
			targetIndex = currentIndex + 1
		} else {
			// At last item - stay in place (no wrap-around)
			targetIndex = currentIndex
		}

		const nextItem = navigableItems[targetIndex]
		if (nextItem === undefined) {
			return
		}
		state.scrollBlock = 'nearest'
		setFocusedEventId(nextItem.id, 'keyboard')
	}

	// K - previous
	const focusPrevious = () => {
		const navigableItems = buildNavigableItems()
		if (navigableItems.length === 0) {
			return
		}

		startKeyboardNavigation?.()
		const focusedEventId = useFocusStore.getState().focusedEventId
		const currentIndex =
			focusedEventId !== null ? navigableItems.findIndex((item) => item.id === focusedEventId) : -1

		let targetIndex: number
		if (currentIndex === -1) {
			targetIndex = navigableItems.length - 1
		} else if (currentIndex > 0) {
			targetIndex = currentIndex - 1
		} else {
			// At first item - stay in place (no wrap-around)
			targetIndex = currentIndex
		}

		const prevItem = navigableItems[targetIndex]
		if (prevItem === undefined) {
			return
		}
		state.scrollBlock = 'nearest'
		setFocusedEventId(prevItem.id, 'keyboard')
	}

	// H - collapse/go to parent, or toggle the focused agent group / working block
	const collapse = () => {
		const focusedEventId = useFocusStore.getState().focusedEventId
		if (!focusedEventId) {
			return
		}

		const currentItem = buildNavigableItems().find((item) => item.id === focusedEventId)
		if (!currentItem) {
			return
		}

		startKeyboardNavigation?.()
		if (currentItem.type === 'workblock') {
			if (
				currentItem.parentCompactionId &&
				!useExpansionStore.getState().expandedWorkBlocks.has(currentItem.id)
			) {
				useExpansionStore.getState().collapseCompaction(currentItem.parentCompactionId)
				setFocusedEventId(currentItem.parentCompactionId, 'keyboard')
				return
			}
			useExpansionStore.getState().collapseWorkBlock(currentItem.id)
			return
		}
		if (currentItem.type === 'compacted') {
			useExpansionStore.getState().collapseCompaction(currentItem.id)
			return
		}
		if (currentItem.type === 'subevent') {
			// Find parent agent group
			const event = events.find((e) => e.id === focusedEventId)
			const parentToolId = currentItem.parentToolId ?? event?.parentToolUseId
			if (parentToolId) {
				const group = agentGroups.get(parentToolId)
				if (!group?.hasPendingApproval) {
					onToggleAgentGroup(parentToolId)
				}
				// Focus parent
				const parentEvent = events.find((e) => e.toolId === parentToolId)
				if (parentEvent) {
					setFocusedEventId(parentEvent.id, 'keyboard')
				}
			}
		} else if (currentItem.type === 'agentgroup' && currentItem.toolId) {
			const group = agentGroups.get(currentItem.toolId)
			const isExpanded = getExpandedAgents().has(currentItem.toolId)
			if (!isExpanded && currentItem.parentBlockId) {
				// Collapsed agent group inside an expanded working block: h closes the block.
				useExpansionStore.getState().collapseWorkBlock(currentItem.parentBlockId)
				setFocusedEventId(currentItem.parentBlockId, 'keyboard')
			} else if (!isExpanded && currentItem.parentCompactionId) {
				useExpansionStore.getState().collapseCompaction(currentItem.parentCompactionId)
				setFocusedEventId(currentItem.parentCompactionId, 'keyboard')
			} else if (!(isExpanded && group?.hasPendingApproval)) {
				onToggleAgentGroup(currentItem.toolId)
			}
		} else if (currentItem.parentBlockId) {
			// Plain event inside an expanded working block: h closes the block.
			useExpansionStore.getState().collapseWorkBlock(currentItem.parentBlockId)
			setFocusedEventId(currentItem.parentBlockId, 'keyboard')
		} else if (currentItem.parentCompactionId) {
			// Row revealed inside the compacted history: h folds the history again.
			useExpansionStore.getState().collapseCompaction(currentItem.parentCompactionId)
			setFocusedEventId(currentItem.parentCompactionId, 'keyboard')
		}
	}

	// L - expand
	const expand = () => {
		const focusedEventId = useFocusStore.getState().focusedEventId
		if (!focusedEventId) {
			return
		}

		const currentItem = buildNavigableItems().find((item) => item.id === focusedEventId)
		if (!currentItem) {
			return
		}

		startKeyboardNavigation?.()
		if (currentItem.type === 'workblock') {
			useExpansionStore.getState().expandWorkBlock(currentItem.id)
			return
		}
		if (currentItem.type === 'compacted') {
			useExpansionStore.getState().expandCompaction(currentItem.id)
			return
		}
		if (currentItem.type === 'agentgroup' && currentItem.toolId) {
			if (!getExpandedAgents().has(currentItem.toolId)) {
				onToggleAgentGroup(currentItem.toolId)
			}
		}
	}

	// I - inspect/expand modal
	const inspect = () => {
		const focusedEventId = useFocusStore.getState().focusedEventId
		if (!focusedEventId || !onRequestModal) {
			return
		}

		const event = events.find((e) => e.id === focusedEventId)
		if (!event || event.eventType !== 'tool_call') {
			return
		}

		const toolResult = event.toolId ? toolResultsByKey[event.toolId] : undefined
		onRequestModal(event, toolResult)
	}

	// U - jump to most recent user message (skips sub-agent user messages)
	const jumpToUser = () => {
		startKeyboardNavigation?.()
		// Find the most recent root-level user message (search from end, skip sub-agent messages)
		for (let i = events.length - 1; i >= 0; i--) {
			const event = events[i]
			if (event === undefined) {
				continue
			}
			if (event.eventType === 'message' && event.role === 'user' && !event.parentToolUseId) {
				state.scrollBlock = 'start'
				setFocusedEventId(event.id, 'keyboard')
				break
			}
		}
	}

	// O - open file
	const openFile = () => {
		const focusedEventId = useFocusStore.getState().focusedEventId
		if (!focusedEventId || !onOpenFile) {
			return
		}

		const event = events.find((e) => e.id === focusedEventId)
		if (!event || event.eventType !== 'tool_call') {
			return
		}

		const fileTools = ['Read', 'Write', 'Edit', 'MultiEdit']
		if (!fileTools.includes(event.toolName || '')) {
			return
		}

		try {
			const parsed = JSON.parse(event.toolInputJson || '{}')
			if (parsed.file_path) {
				onOpenFile(parsed.file_path)
			}
		} catch {
			// Ignore
		}
	}

	// Shift+G - jump to bottom of the last visible row. The first scrollToIndex uses the virtualizer's estimate for
	// unrendered rows, so it is re-issued on the next two frames to settle on the measured offset (CORE-1179). Each
	// retry re-reads the visible items, and a manual wheel/touch scroll cancels the retries (CORE-1258).
	const jumpToBottom = () => {
		let attempt = 0
		const scrollOnce = () => {
			attempt += 1
			const virtualizer = virtualizerRef?.current
			const items = visibleItemsRef?.current
			if (!virtualizer || !items || items.length === 0) {
				return
			}
			recordSendScrollDiagnostic('jump_to_bottom_before_scroll', {
				attempt,
				targetIndex: items.length - 1,
				itemCount: items.length,
				virtualTotalSize: virtualizer.getTotalSize(),
			})
			virtualizer.scrollToIndex(items.length - 1, { align: 'end' })
			recordSendScrollDiagnostic('jump_to_bottom_after_scroll', {
				attempt,
				targetIndex: items.length - 1,
				itemCount: items.length,
				virtualTotalSize: virtualizer.getTotalSize(),
			})
		}
		const items = visibleItemsRef?.current
		if (!items || items.length === 0) {
			return
		}
		const lastItem = items[items.length - 1]
		if (lastItem === undefined) {
			return
		}
		scrollOnce()
		setFocusedEventId(lastItem.id, 'keyboard')
		recordSendScrollDiagnostic('conversation_keyboard_focus_requested', { itemCount: items.length })

		const scrollEl = virtualizerRef?.current?.scrollElement
		let raf1: number | null = null
		let raf2: number | null = null
		const cancelRetries = (event?: Event) => {
			recordSendScrollDiagnostic('jump_to_bottom_retries_finished', {
				reason: event?.type ?? 'completed',
			})
			if (raf1 !== null) {
				cancelAnimationFrame(raf1)
			}
			if (raf2 !== null) {
				cancelAnimationFrame(raf2)
			}
			raf1 = null
			raf2 = null
			scrollEl?.removeEventListener('wheel', cancelRetries)
			scrollEl?.removeEventListener('touchmove', cancelRetries)
		}
		scrollEl?.addEventListener('wheel', cancelRetries, { passive: true })
		scrollEl?.addEventListener('touchmove', cancelRetries, { passive: true })
		raf1 = requestAnimationFrame(() => {
			scrollOnce()
			raf2 = requestAnimationFrame(() => {
				scrollOnce()
				cancelRetries()
			})
		})
	}

	// gg - jump to top (true DOM top, precondition-free)
	const jumpToTop = () => {
		const virtualizer = virtualizerRef?.current
		if (!virtualizer) {
			return
		}
		virtualizer.scrollToIndex(0, { align: 'start' })
		const firstEvent = rootEvents[0]
		if (firstEvent !== undefined) {
			setFocusedEventId(firstEvent.id, 'keyboard')
		}
	}

	const handleFocusChange = (id: string | null, source: 'mouse' | 'keyboard') => {
		if (id === null) {
			useFocusStore.getState().clearFocus()
		} else {
			setFocusedEventId(id, source)
		}
	}

	return {
		focusNext,
		focusPrevious,
		collapse,
		expand,
		inspect,
		jumpToUser,
		openFile,
		setFocusedEventId,
		focusEvent,
		jumpToBottom,
		jumpToTop,
		handleFocusChange,
	}
}

export type ConversationNavigationController = ReturnType<typeof makeConversationNavigationController>

// Scroll into view on keyboard navigation: a focus-store listener held while the Subscription is declared (the
// hook's mount-scoped effect). It fires only when focus is set from the keyboard, never on streamed events (CORE-1258).
export const conversationNavigationScrollStream = (input: {
	readonly state: ConversationNavigationState
	readonly virtualizerRef?: { readonly current: ConversationNavigationVirtualizer | null } | undefined
	readonly visibleEventIndexRef?: { readonly current: ReadonlyMap<string, number> } | undefined
}): Stream.Stream<never> =>
	heldStream({
		hold: () =>
			useFocusStore.subscribe((focus, prevFocus) => {
				// Unrelated store writes (e.g. isEditorFocused) must not re-scroll.
				if (focus.focusedEventId === prevFocus.focusedEventId && focus.focusSource === prevFocus.focusSource) {
					return
				}
				if (focus.focusedEventId === null || focus.focusSource !== 'keyboard') {
					return
				}
				const focusedEventId = focus.focusedEventId
				const virtualizer = input.virtualizerRef?.current
				if (!virtualizer) {
					return
				}
				const index =
					input.visibleEventIndexRef?.current.get(focusedEventId) ??
					input.state.rootEvents.findIndex((e) => e.id === focusedEventId)
				if (index < 0) {
					return
				}
				const align = input.state.scrollBlock === 'start' ? 'start' : 'auto'
				recordSendScrollDiagnostic('keyboard_focus_scroll_before', {
					index,
					align,
					virtualTotalSize: virtualizer.getTotalSize(),
				})
				virtualizer.scrollToIndex(index, { align })
				recordSendScrollDiagnostic('keyboard_focus_scroll_after', {
					index,
					align,
					virtualTotalSize: virtualizer.getTotalSize(),
				})
			}),
	})

export type ConversationNavigationAction =
	| 'focusNext'
	| 'focusPrevious'
	| 'collapse'
	| 'expand'
	| 'inspect'
	| 'jumpToUser'
	| 'openFile'
	| 'jumpToBottom'
	| 'jumpToTop'

// `useConversationNavigationHotkeys`: one action per key press. Declare the Subscription only while the hook was
// not `disabled`, and key it on the scopes.
export const conversationNavigationHotkeyStream = (input: {
	readonly scopes: readonly HotkeyScope[]
}): Stream.Stream<ConversationNavigationAction> => {
	const options = { scopes: input.scopes, area: 'MAIN' } as const
	const bind = (keys: string, action: ConversationNavigationAction, preventDefault?: boolean) =>
		appHotkeyStream(keys, { ...options, preventDefault }).pipe(
			Stream.map((): ConversationNavigationAction => action),
		)
	return Stream.mergeAll(
		[
			bind('j, ArrowDown', 'focusNext', true),
			bind('k, ArrowUp', 'focusPrevious', true),
			bind('h', 'collapse'),
			bind('l', 'expand'),
			bind('i', 'inspect'),
			bind('u', 'jumpToUser'),
			bind('o', 'openFile'),
			bind('shift+g', 'jumpToBottom'),
			bind('g>g', 'jumpToTop', true),
		],
		{ concurrency: 'unbounded' },
	)
}

// The body of a Command that answers a key press.
export const runConversationNavigationAction = (
	controller: ConversationNavigationController,
	action: ConversationNavigationAction,
): Effect.Effect<void> => Effect.sync(() => controller[action]())

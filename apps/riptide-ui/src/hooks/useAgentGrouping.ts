import { buildAgentGroups, type ConversationEvent } from '@humanlayer/ui/components/conversation-stream'

/**
 * Combined state for agent expansion.
 * By combining these into a single state object, we can make atomic updates
 * and avoid circular dependencies in the update that auto-expands.
 */
export interface ExpansionState {
	/** Currently expanded agent IDs */
	expanded: Set<string>
	/** Saved expansion state from before auto-expanding for approvals (null if not in auto-expand mode) */
	savedBeforeApproval: Set<string> | null
}

// `useAgentGrouping(events, toolResultsByKey)` as pure functions over the owner's Model. The Model holds an
// `opaque<ExpansionState>()` (start from `initialExpansionState()`). `view` calls `agentGrouping(events, toolResults)`;
// the hook's effect is `autoExpandAgentsWithPendingApprovals`: run it in the `update` that stores new `events` or
// `toolResultsByKey` and keep the state it returns. The hook's `expandedAgents` is `state.expanded`.

export type AgentGrouping = ReturnType<typeof buildAgentGroups>

export const initialExpansionState = (): ExpansionState => ({ expanded: new Set(), savedBeforeApproval: null })

export const agentGrouping = (
	events: ConversationEvent[],
	toolResultsByKey?: Record<string, ConversationEvent>,
): AgentGrouping => buildAgentGroups(events, toolResultsByKey)

// The hook's effect body. Returns `prev` itself when nothing changes.
export const autoExpandAgentsWithPendingApprovals = (prev: ExpansionState, grouping: AgentGrouping): ExpansionState => {
	if (!grouping.hasSubAgents) {
		return prev
	}

	const agentsWithPendingApprovals = new Set<string>()
	grouping.agentGroups.forEach((group, agentId) => {
		if (group.hasPendingApproval) {
			agentsWithPendingApprovals.add(agentId)
		}
	})

	if (agentsWithPendingApprovals.size > 0) {
		const needsExpanding = [...agentsWithPendingApprovals].some((id) => !prev.expanded.has(id))
		const needsToSaveState = prev.savedBeforeApproval === null
		if (!needsExpanding && !needsToSaveState) {
			return prev
		}
		return {
			expanded: new Set([...prev.expanded, ...agentsWithPendingApprovals]),
			savedBeforeApproval: prev.savedBeforeApproval ?? new Set(prev.expanded),
		}
	}

	if (prev.savedBeforeApproval !== null) {
		return { expanded: prev.savedBeforeApproval, savedBeforeApproval: null }
	}
	return prev
}

// The hook's `toggleAgentGroup`.
export const toggleAgentGroup = (prev: ExpansionState, agentId: string): ExpansionState => {
	const next = new Set(prev.expanded)
	if (next.has(agentId)) {
		next.delete(agentId)
	} else {
		next.add(agentId)
	}
	return { ...prev, expanded: next }
}

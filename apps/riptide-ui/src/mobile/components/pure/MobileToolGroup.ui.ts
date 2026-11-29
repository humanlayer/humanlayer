import type { Html } from '@effect/ui/html'
import type { PermissionUpdate } from '@humanlayer/db/zodschemas/permission-update'
import type { ConversationEvent } from '@humanlayer/ui/components/conversation-stream'
import { EventIcon } from '@humanlayer/ui/components/conversation-stream/event-icon.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { cn } from '@humanlayer/ui/lib/utils'
import { ChevronDown } from 'lucide'

import { MobileMessageRow } from '@/mobile/components/pure/MobileMessageRow.ui'
import { getMobileToolDisplayLabel } from '@/utils/mobile-conversation-events'

// The port of `MobileToolGroup`: CONSECUTIVE tool calls in one block. The header shows the tool count and the most recent
// tool label, and a tap on it collapses or expands the whole block. A pending approval keeps the block (and its own row)
// open so it stays actionable. `onToggleCollapsed` is the message itself; `onToggleExpand(eventId)` and the approval
// callbacks take what the React callbacks took and return the parent's message.
//   MobileToolGroup(h, { events, collapsed, onToggleCollapsed: ToggledGroup(), expandedEventIds,
//     onToggleExpand: (eventId) => ToggledRow({ eventId }), onApprove: (id) => ..., onDeny: (id) => ...,
//     onApproveWithSuggestions: (id, applied) => ..., onCancelDeny: CancelledDeny() })
export const MobileToolGroup = <Msg>(
	h: Html.H<Msg>,
	input: {
		/** Consecutive tool_call events, in chronological order. */
		readonly events: ConversationEvent[]
		readonly toolResultsByKey?: Record<string, ConversationEvent> | undefined
		readonly workingDir?: string | undefined
		readonly fileSnapshots?: Record<string, string> | undefined
		readonly onOpenFile?: ((filePath: string) => Msg) | undefined
		readonly onApprove: (approvalId: string) => Msg
		readonly onDeny: (approvalId: string) => Msg
		readonly onApproveWithSuggestions: (approvalId: string, applied: PermissionUpdate[]) => Msg
		/** Hide Approve/Deny controls for viewers without approval permission. */
		readonly approvalActionsHidden?: boolean | undefined
		readonly approvingApprovalId?: string | null | undefined
		readonly denyingApprovalId?: string | null | undefined
		readonly onCancelDeny: Msg
		/** Whole-block collapse state. */
		readonly collapsed: boolean
		readonly onToggleCollapsed: Msg
		/** Per-tool-row expansion within the block. */
		readonly expandedEventIds: ReadonlySet<string>
		readonly onToggleExpand: (eventId: string) => Msg
	},
) => {
	const {
		events,
		toolResultsByKey,
		workingDir,
		fileSnapshots,
		onOpenFile,
		approvalActionsHidden = false,
		approvingApprovalId,
		denyingApprovalId,
		collapsed,
		expandedEventIds,
	} = input
	const count = events.length
	const latest = events[events.length - 1]
	const hasPending = events.some((event) => event.approvalStatus === 'pending' && !!event.approvalId)
	// A pending approval must stay visible even if the user collapsed the block.
	const isCollapsed = collapsed && !hasPending

	return h.div.class('bg-background').children(
		h.button
			.attr('type', 'button')
			.on('click', input.onToggleCollapsed)
			.class(
				cn(
					'flex min-h-[44px] w-full items-center gap-2 border-0 bg-transparent px-4 text-left text-inherit cursor-pointer',
					'hover:bg-accent/5 active:bg-accent/10 transition-colors',
				),
			)
			.children(
				Icon(h, 'ChevronDown', ChevronDown, {
					class: cn(
						'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
						isCollapsed && '-rotate-90',
					),
				}),
				h.span
					.class('text-xs font-medium text-muted-foreground')
					.children(String(count), ' Tool Call', count === 1 ? '' : 's'),
				latest &&
					h.span.class('flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground').children(
						EventIcon(h, {
							type: latest.eventType,
							role: latest.role,
							toolName: latest.toolName,
							isCompleted: latest.isCompleted,
							size: 'sm',
						}),
						h.span.class('min-w-0 truncate').children(getMobileToolDisplayLabel(latest)),
					),
			),
		!isCollapsed &&
			h.div.class('ml-[1.35rem] border-l border-border/50').children(
				events.map((event) =>
					MobileMessageRow(h, {
						key: event.id,
						event,
						toolResult: event.toolId ? toolResultsByKey?.[event.toolId] : undefined,
						workingDir,
						fileSnapshots,
						onOpenFile,
						onApprove: input.onApprove,
						onDeny: input.onDeny,
						onApproveWithSuggestions: input.onApproveWithSuggestions,
						approvalActionsHidden,
						isApproving: !!event.approvalId && event.approvalId === approvingApprovalId,
						isDenying: !!event.approvalId && event.approvalId === denyingApprovalId,
						onCancelDeny: input.onCancelDeny,
						// Pending approvals auto-expand so the Approve/Deny actions render.
						isExpanded: expandedEventIds.has(event.id) || event.approvalStatus === 'pending',
						onToggleExpand: input.onToggleExpand(event.id),
					}),
				),
			),
	)
}

import { ChevronDown } from 'lucide-react'

// The React PendingApprovalIndicator as it was before it became an adapter, with the session detail read replaced by props.
export function ReactPendingApprovalIndicator({
	pendingCount,
	needsApproval,
	oldestInViewport,
	onClick,
}: {
	pendingCount: number
	needsApproval: boolean
	oldestInViewport: boolean
	onClick: () => void
}) {
	const visible = pendingCount > 0 && needsApproval && !oldestInViewport

	return (
		<div
			className={`absolute bottom-0 left-0 right-0 p-2 cursor-pointer transition-[opacity,transform] duration-300 ease-in-out z-10 ${
				visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-full pointer-events-none'
			}`}
			onClick={onClick}
		>
			<div className="flex items-center justify-center gap-1 font-mono text-xs uppercase tracking-wider text-muted-foreground bg-background/90 border-t border-border/50 py-1 shadow-sm hover:bg-background transition-colors">
				<span>{pendingCount > 1 ? `${pendingCount} Pending Approvals` : 'Pending Approval'}</span>
				<ChevronDown className="w-3 h-3 animate-bounce will-change-transform" />
			</div>
		</div>
	)
}

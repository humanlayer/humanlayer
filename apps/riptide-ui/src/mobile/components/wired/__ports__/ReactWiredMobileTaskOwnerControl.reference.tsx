import { Avatar, AvatarFallback, AvatarImage } from '@humanlayer/ui/components/avatar'
import { Button } from '@humanlayer/ui/components/button'
import { Pencil } from 'lucide-react'

// The React WiredMobileTaskOwnerControl as it was before it became an adapter, with the auth, members and dialog reads
// replaced by props. The closed reassignment dialog drew nothing, so it is left out.
export function ReactWiredMobileTaskOwnerControl({
	ownerFullName,
	ownerInitials,
	profilePictureUrl,
	canReassignOwner,
}: {
	ownerFullName: string
	ownerInitials: string
	profilePictureUrl: string | undefined
	canReassignOwner: boolean
}) {
	return (
		<div className="shrink-0 border-b border-border px-4 py-3">
			<div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Owner</div>
			<Button
				type="button"
				variant="ghost"
				className="h-auto max-w-full justify-start gap-2 p-0 text-sm text-muted-foreground hover:bg-transparent hover:text-accent"
				disabled={!canReassignOwner}
				aria-label={canReassignOwner ? `Reassign owner ${ownerFullName}` : undefined}
			>
				<Avatar className="size-6 shrink-0">
					<AvatarImage src={profilePictureUrl ?? ''} alt={ownerFullName} />
					<AvatarFallback className="text-[9px]">{ownerInitials}</AvatarFallback>
				</Avatar>
				<span className="min-w-0 truncate font-mono">{ownerFullName}</span>
				{canReassignOwner && <Pencil className="size-3.5 shrink-0 text-accent" />}
			</Button>
		</div>
	)
}

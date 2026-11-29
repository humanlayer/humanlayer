import type { Session } from '@humanlayer/db/tables/sessions'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { Users } from 'lucide-react'
import { useState } from 'react'

import { useOrgMembers } from '@/hooks/useOrgMembers'
import {
	PromptAccessDialog as PromptAccessDialogPort,
	PromptAccessDialogEvents,
} from '@/minimalist/components/PromptAccessDialog.ui'
import { memberFirstName, memberName, usePromptSharing, useSessionAccess } from '@/minimalist/lib/access'
import { useUi } from '@/minimalist/lib/ui-state'

/** Who else may prompt this session, and for how long. Everyone on the list shares one countdown. */
export function PromptAccessDialog({ session, onClose }: { session: Session; onClose: () => void }) {
	const { showToast } = useUi()
	return (
		<Island
			component={PromptAccessDialogPort}
			props={{ session }}
			onEmit={(event) =>
				PromptAccessDialogEvents.match(event, {
					RequestedClose: () => onClose(),
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}

/** "2 can prompt · 42m" in the thread header while sharing is on; the creator clicks it to change the list. */
export function SharingPill({ session }: { session: Session }) {
	const sharing = usePromptSharing(session)
	const { canManageSession: canManage } = useSessionAccess(session)
	const { membersMap } = useOrgMembers()
	const [open, setOpen] = useState(false)
	if (!sharing.active) return null
	const people = sharing.userIds.map((id) => memberName(membersMap.get(id)))
	const who =
		sharing.userIds.length === 1
			? memberFirstName(membersMap.get(sharing.userIds[0] ?? ''))
			: `${people.length} people`
	const label = `${who} can prompt${sharing.left ? ` · ${sharing.left}` : ''}`
	const title = `${people.join(', ')} can prompt this session${sharing.left ? ` for ${sharing.left} more` : ''}`
	if (!canManage)
		return (
			<span className="muted sharing" title={title}>
				<Users className="i sm" strokeWidth={1.6} />
				{label}
			</span>
		)
	return (
		<>
			<button type="button" className="btn ghost sharing" title={title} onClick={() => setOpen(true)}>
				<Users className="i sm" strokeWidth={1.6} />
				{label}
			</button>
			{open ? <PromptAccessDialog session={session} onClose={() => setOpen(false)} /> : null}
		</>
	)
}

import type { Html } from '@effect/ui/html'

import { Badge } from '../../components/badge.ui'
import type { OrganizationMember } from '../member'

// The status badge: `MemberStatusBadge(h, { status })`. The label is drawn, so the caller adds nothing.
export const MemberStatusBadge = <Msg>(h: Html.H<Msg>, input: Pick<OrganizationMember, 'status'>) =>
  Badge(h, {
    variant: input.status === 'active' ? 'default' : 'outline',
    class: input.status === 'inactive' ? 'border-muted-foreground/50 text-muted-foreground' : undefined,
  }).children(input.status === 'active' ? 'Active' : 'Inactive')

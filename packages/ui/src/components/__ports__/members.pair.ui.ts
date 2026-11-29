import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DataTable } from '../../administration/DataTable.ui'
import type { OrganizationMember } from '../../administration/member'
import {
  MemberDetailsInformation,
  MemberDetailsProfile,
  MemberLifecycleActions,
} from '../../administration/members/MemberDetailsSections.ui'
import { MemberLifecycleConfirmationDialog } from '../../administration/members/MemberLifecycleConfirmationDialog.ui'
import { createOrganizationMemberColumns } from '../../administration/members/organization-member-columns.ui'

export const MEMBER_ADA: OrganizationMember = {
  id: 'user_01',
  email: 'ada.lovelace@example.com',
  firstName: 'Ada',
  lastName: 'Lovelace',
  profilePictureUrl: undefined,
  role: 'admin',
  membershipId: 'om_01',
  status: 'active',
  createdAt: '2024-03-05T10:00:00.000Z',
  metricsAdvancedEnabled: true,
}

export const MEMBER_GRACE: OrganizationMember = {
  id: 'user_02',
  email: 'grace@example.com',
  firstName: undefined,
  lastName: undefined,
  profilePictureUrl: undefined,
  role: 'member',
  membershipId: 'om_02',
  status: 'inactive',
  createdAt: '2023-11-20T08:30:00.000Z',
  metricsAdvancedEnabled: false,
}

export const MEMBER_ROWS: OrganizationMember[] = [MEMBER_ADA, MEMBER_GRACE]

export const MembersPairVariant = Schema.Literals([
  'profile-active',
  'profile-inactive',
  'information',
  'information-loading',
  'actions-active',
  'actions-inactive',
  'dialog-deactivate',
  'dialog-remove',
  'table',
  'table-metrics',
])

const MembersPairMessage = UiSchema.TaggedEnum({ Noop: {} })

export const MembersPairDemo = Html.component({
  name: 'MembersPairDemo',
  props: Schema.Struct({ variant: MembersPairVariant }),
  model: Schema.Struct({}),
  message: MembersPairMessage,
}).make({
  init: () => ({}),
  update: { Noop: ($) => $.model },
  view: (h) => {
    const noop = MembersPairMessage.Noop()
    const columns = (metrics: boolean) =>
      createOrganizationMemberColumns<typeof noop>({
        onSelect: () => noop,
        onChangeRole: () => noop,
        onReactivate: () => noop,
        onRequestLifecycleAction: () => noop,
        onSortJoined: () => noop,
        rolePending: false,
        reactivatePending: false,
        deactivatePending: false,
        removePending: false,
        metricsAdvanced: metrics ? { onToggle: () => noop, pending: false } : undefined,
      })
    const content = () => {
      switch (h.props.variant) {
        case 'profile-active':
          return h.div.class('space-y-4').children(MemberDetailsProfile(h, { user: MEMBER_ADA }))
        case 'profile-inactive':
          return h.div.class('space-y-4').children(MemberDetailsProfile(h, { user: MEMBER_GRACE }))
        case 'information':
        case 'information-loading':
          return MemberDetailsInformation(h, {
            user: MEMBER_ADA,
            statsLoading: h.props.variant === 'information-loading',
            sessions: 12,
            comments: 34,
            activeWeeks: 5,
            rolePending: false,
            onChangeRole: noop,
          })
        case 'actions-active':
        case 'actions-inactive':
          return MemberLifecycleActions(h, {
            inactive: h.props.variant === 'actions-inactive',
            reactivatePending: false,
            deactivatePending: false,
            removePending: false,
            onReactivate: noop,
            onDeactivate: noop,
            onRemove: noop,
          })
        case 'dialog-deactivate':
        case 'dialog-remove':
          return MemberLifecycleConfirmationDialog(h, {
            action: h.props.variant === 'dialog-deactivate' ? 'deactivate' : 'remove',
            email: MEMBER_ADA.email,
            open: true,
            pending: false,
            onClose: noop,
            onConfirm: noop,
          })
        case 'table':
          return DataTable(h, { columns: columns(false), data: MEMBER_ROWS })
        case 'table-metrics':
          return DataTable(h, { columns: columns(true), data: MEMBER_ROWS })
      }
    }
    return h.div.class('w-[760px] p-4').children(content())
  },
})

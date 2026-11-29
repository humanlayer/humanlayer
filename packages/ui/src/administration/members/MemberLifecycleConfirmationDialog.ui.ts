import { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/alert-dialog.ui'
import type { OrganizationMember } from '../member'
import type { MemberDestructiveAction } from './MemberLifecycleConfirmationDialog'

// `onClose` is the message for `onOpenChange(false)` (Cancel, Escape, and the confirm button, which closes first as Radix's does); `onConfirm` is the message for the confirm click.
export const MemberLifecycleConfirmationDialog = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly action: MemberDestructiveAction
    readonly email: OrganizationMember['email']
    readonly open: boolean
    readonly pending: boolean
    readonly onClose: Msg
    readonly onConfirm: Msg
  },
) => {
  const deactivating = input.action === 'deactivate'
  const confirmLabel = () => {
    if (input.pending) {
      return deactivating ? 'Deactivating...' : 'Removing...'
    }
    return deactivating ? 'Deactivate User' : 'Remove User'
  }
  return AlertDialog(h, {
    key: input.key,
    props: { open: input.open },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => input.onClose,
    },
    view: (dialog) =>
      AlertDialogContent(h, dialog, {
        children: [
          AlertDialogHeader(h).children(
            AlertDialogTitle(h, dialog).children(
              deactivating ? 'Deactivate user?' : 'Remove user from organization?',
            ),
            AlertDialogDescription(h, dialog).children(
              deactivating
                ? `Deactivating ${input.email} prevents them from logging in, revokes active sessions through WorkOS, preserves their membership for later reactivation, and removes them from billing counts.`
                : `This will remove ${input.email} from your organization. They will lose access to all organization resources, and the membership must be re-created to add them back.`,
            ),
          ),
          AlertDialogFooter(h).children(
            AlertDialogCancel(h, dialog).disabled(input.pending).children('Cancel'),
            AlertDialogAction(h, dialog, {
              class:
                'bg-background text-destructive border-destructive hover:bg-destructive hover:text-background focus-visible:border-destructive focus-visible:ring-destructive/50',
            })
              .on('click', input.onConfirm)
              .disabled(input.pending)
              .children(confirmLabel()),
          ),
        ],
      }) ?? View.text(''),
  })
}

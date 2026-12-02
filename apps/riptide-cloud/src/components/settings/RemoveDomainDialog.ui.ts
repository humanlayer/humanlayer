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
} from '@humanlayer/ui/components/alert-dialog.ui'

const VERIFIED_ACTION_CLASS = 'bg-destructive text-destructive-foreground hover:bg-destructive/90'

const verifiedDescription = <Msg>(h: Html.H<Msg>, domain: string) => [
	h.strong.children('Warning:'),
	' Removing the verified domain',
	' ',
	h.strong.children(domain),
	' will:',
	h.ul
		.class('mt-2 list-disc list-inside space-y-1')
		.children(
			h.li.children('Prevent users with this email domain from automatically joining your organization'),
			h.li.children('Disable SSO for users from this domain'),
			h.li.children('Require manual invitations for new users from this domain'),
		),
	h.p
		.class('mt-3')
		.children("This action cannot be undone. You'll need to re-verify the domain if you want to add it back."),
]

const descriptionOf = <Msg>(h: Html.H<Msg>, isVerified: boolean, domain: string) =>
	isVerified ? verifiedDescription(h, domain) : unverifiedDescription(h, domain)

const unverifiedDescription = <Msg>(h: Html.H<Msg>, domain: string) => [
	'Are you sure you want to remove ',
	h.strong.children(domain),
	"? This domain hasn't been verified yet.",
]

// Controlled confirmation: `onOpenChange(false)` becomes `onClose` (Cancel, the action, Escape); `onConfirm` runs on the action's click.
// `RemoveDomainDialog(h, { open, domainToRemove, isPending, onClose: () => msg, onConfirm: () => msg })`.
export const RemoveDomainDialog = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly open: boolean
		readonly domainToRemove: { readonly domain: string; readonly isVerified: boolean } | null
		readonly isPending: boolean
		readonly onClose: () => NoInfer<Msg>
		readonly onConfirm: () => NoInfer<Msg>
	},
) => {
	const { domainToRemove } = input
	const isVerified = domainToRemove?.isVerified === true
	const domain = domainToRemove?.domain ?? ''

	return AlertDialog(h, {
		props: { open: input.open },
		onEmit: {
			RequestedOpen: () => undefined,
			RequestedClose: () => input.onClose(),
		},
		view: (alertDialog) =>
			AlertDialogContent(h, alertDialog, {
				children: [
					AlertDialogHeader(h).children(
						AlertDialogTitle(h, alertDialog).children(
							isVerified ? 'Remove Verified Domain?' : 'Remove Domain?',
						),
						AlertDialogDescription(h, alertDialog).children(...descriptionOf(h, isVerified, domain)),
					),
					AlertDialogFooter(h).children(
						AlertDialogCancel(h, alertDialog).children('Cancel'),
						AlertDialogAction(h, alertDialog, { class: isVerified ? VERIFIED_ACTION_CLASS : '' })
							.on('click', () => input.onConfirm())
							.children(input.isPending ? 'Removing...' : 'Remove Domain'),
					),
				],
			}) ?? View.text(''),
	})
}

import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'
import { Pencil } from 'lucide'

import { OwnerReassignmentDialog } from '@/components/OwnerReassignmentDialog.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { resolveTaskOwnerDisplay } from '@/hooks/task-detail/useTaskOwnerDisplay'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import { orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { canReassignTaskOwner } from '@/lib/tasks/can-reassign-task-owner'

export const WiredMobileTaskOwnerControlProps = Schema.Struct({
	taskId: Schema.String,
	taskName: Schema.String,
	resourceOwnerUserId: Schema.String,
})

const WiredMobileTaskOwnerControlMessage = UiSchema.TaggedEnum({
	ChangedAuth: {
		userId: Schema.NullOr(Schema.String),
		role: Schema.NullOr(Schema.String),
		roles: opaque<ReadonlyArray<string>>(),
	},
	ChangedMembers: { membersMap: opaque<ReadonlyMap<string, OrgMember>>() },
	ClickedOwner: {},
	RequestedCloseOwnerDialog: {},
})

const EMPTY_ROLES: ReadonlyArray<string> = []

// Draw it as `WiredMobileTaskOwnerControl(h, { props: { taskId, taskName, resourceOwnerUserId } })`. The reassignment dialog
// is the control's last child: it is a top-layer popup, so it adds nothing to the layout.
export const WiredMobileTaskOwnerControl = Html.component({
	name: 'WiredMobileTaskOwnerControl',
	props: WiredMobileTaskOwnerControlProps,
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		role: Schema.NullOr(Schema.String),
		roles: opaque<ReadonlyArray<string>>(),
		membersMap: opaque<ReadonlyMap<string, OrgMember>>(),
		ownerDialogOpen: Schema.Boolean,
	}),
	message: WiredMobileTaskOwnerControlMessage,
}).make({
	init: () => ({
		userId: null,
		role: null,
		roles: EMPTY_ROLES,
		membersMap: new Map<string, OrgMember>(),
		ownerDialogOpen: false,
	}),
	update: {
		ChangedAuth: ($, { userId, role, roles }) => $.evolve({ userId, role, roles }),
		ChangedMembers: ($, { membersMap }) => $.evolve({ membersMap }),
		ClickedOwner: ($) => $.evolve({ ownerDialogOpen: true }),
		RequestedCloseOwnerDialog: ($) => $.evolve({ ownerDialogOpen: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) =>
					WiredMobileTaskOwnerControlMessage.ChangedAuth({
						userId: auth.user?.id ?? null,
						role: auth.role ?? null,
						roles: auth.roles ?? EMPTY_ROLES,
					}),
				),
			),
		),
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(
				Stream.map(({ membersMap }) => WiredMobileTaskOwnerControlMessage.ChangedMembers({ membersMap })),
			),
		),
	],
	view: (h, model) => {
		const { taskId, taskName, resourceOwnerUserId } = h.props
		const ownerMember = model.membersMap.get(resourceOwnerUserId)
		const { ownerFullName, ownerInitials } = resolveTaskOwnerDisplay(resourceOwnerUserId, ownerMember)
		const canReassignOwner = canReassignTaskOwner(resourceOwnerUserId === model.userId, model.role, model.roles)

		return h.div.class('shrink-0 border-b border-border px-4 py-3').children(
			h.div
				.class('mb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground')
				.children('Owner'),
			Button(h, {
				type: 'button',
				variant: 'ghost',
				class: 'h-auto max-w-full justify-start gap-2 p-0 text-sm text-muted-foreground hover:bg-transparent hover:text-accent',
			})
				.disabled(!canReassignOwner)
				.on('click', WiredMobileTaskOwnerControlMessage.ClickedOwner())
				.attr('aria-label', canReassignOwner ? `Reassign owner ${ownerFullName}` : undefined)
				.children(
					Avatar(h, {
						props: { src: ownerMember?.profilePictureUrl ?? '' },
						view: (avatar) =>
							AvatarRoot(h, avatar, { class: 'size-6 shrink-0' }).children(
								AvatarImage(h, avatar, { alt: ownerFullName }),
								AvatarFallback(h, avatar, { class: 'text-[9px]' })?.children(ownerInitials),
							),
					}),
					h.span.class('min-w-0 truncate font-mono').children(ownerFullName),
					canReassignOwner
						? Icon(h, 'Pencil', Pencil, { class: 'size-3.5 shrink-0 text-accent' })
						: undefined,
				),
			canReassignOwner || model.ownerDialogOpen
				? OwnerReassignmentDialog(h, {
						props: {
							open: model.ownerDialogOpen,
							taskId,
							taskName,
							currentOwnerUserId: resourceOwnerUserId,
						},
						onEmit: {
							RequestedClose: () => WiredMobileTaskOwnerControlMessage.RequestedCloseOwnerDialog(),
						},
					})
				: undefined,
		)
	},
})

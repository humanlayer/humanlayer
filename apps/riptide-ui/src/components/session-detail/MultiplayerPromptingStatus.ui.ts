import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	Avatar,
	AvatarFallback,
	AvatarGroup,
	AvatarGroupCount,
	AvatarImage,
	AvatarRoot,
} from '@humanlayer/ui/components/avatar.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'
import { ChevronDown, Clock3 } from 'lucide'

import { participantStatus, type CollaborationParticipant } from '@/hooks/session-detail/response-editor-presence'

export interface MultiplayerPromptingParticipant {
	id: string
	email: string
	firstName?: string
	lastName?: string
	profilePictureUrl?: string
}

export const MultiplayerPromptingStatusProps = Schema.Struct({
	participants: opaque<MultiplayerPromptingParticipant[]>(),
	liveParticipants: Schema.optional(opaque<readonly CollaborationParticipant[]>()),
	checkingPresence: Schema.optional(Schema.Boolean),
	countdown: Schema.String,
	isOwner: Schema.Boolean,
})

export const MultiplayerPromptingStatusEvents = UiSchema.TaggedEnum({ RequestedManage: {} })

const MultiplayerPromptingStatusMessage = UiSchema.TaggedEnum({ ClickedManage: {} })

export const MultiplayerPromptingStatus = Html.component({
	name: 'MultiplayerPromptingStatus',
	props: MultiplayerPromptingStatusProps,
	model: Schema.Struct({}),
	message: MultiplayerPromptingStatusMessage,
	events: MultiplayerPromptingStatusEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedManage: ($) => $.emit(MultiplayerPromptingStatusEvents.RequestedManage()),
	},
	view: (h) => {
		const { participants, liveParticipants, checkingPresence, countdown, isOwner } = h.props
		const details = liveParticipants
			? h.div.class('response-presence font-mono').children(
					checkingPresence && h.p.children('Checking presence…'),
					liveParticipants.map((participant) =>
						h.p
							.key(participant.memberId)
							.children(`${participant.displayName} · ${participantStatus(participant)}`),
					),
				)
			: null
		const shown = liveParticipants ?? participants
		const avatars = liveParticipants
			? liveParticipants.slice(0, 3).map((participant) => {
					const status = `${participant.displayName} · ${participantStatus(participant)}`
					const present = participant.presence === 'present'
					return h.span
						.key(participant.memberId)
						.class('relative inline-flex')
						.attr('title', status)
						.children(
							Avatar(h, {
								key: participant.memberId,
								props: { src: participant.photoUrl },
								view: (avatar) =>
									AvatarRoot(h, avatar, { class: 'size-5' })
										.attr('aria-label', status)
										.children(
											AvatarImage(h, avatar, { alt: '' }),
											AvatarFallback(h, avatar, {
												class: 'bg-muted text-[8px] font-medium text-foreground',
											})?.children(participant.displayName[0]?.toUpperCase() || '?'),
										),
							}),
							h.span
								.attr('aria-hidden', 'true')
								.class('response-presence-marker absolute bottom-0 left-0')
								.attr('data-presence', participant.presence)
								.style({
									borderColor: present ? 'var(--terminal-success)' : 'var(--terminal-border)',
									backgroundColor: present ? 'var(--terminal-success)' : 'var(--terminal-bg)',
								}),
						)
				})
			: participants.slice(0, 3).map((participant) => {
					const initials =
						`${participant.firstName?.[0] ?? ''}${participant.lastName?.[0] ?? ''}` ||
						participant.email[0]?.toUpperCase() ||
						'?'
					return Avatar(h, {
						key: participant.id,
						props: { src: participant.profilePictureUrl ?? '' },
						view: (avatar) =>
							AvatarRoot(h, avatar, { class: 'size-5' }).children(
								AvatarImage(h, avatar, { alt: '' }),
								AvatarFallback(h, avatar, {
									class: 'bg-muted text-[8px] font-medium text-foreground',
								})?.children(initials),
							),
					})
				})
		const statusContent = h.span
			.class('response-presence flex min-w-0 items-center gap-1.5')
			.attr('data-testid', 'multiplayer-prompting-status')
			.children(
				AvatarGroup(h, { class: 'shrink-0 *:data-[slot=avatar]:ring-0 -space-x-1.5' })
					.attr('data-testid', 'multiplayer-prompting-avatars')
					.children(
						avatars,
						shown.length > 3 &&
							AvatarGroupCount(h, { class: 'size-5 text-[8px] ring-0' }).children(`+${shown.length - 3}`),
					),
				checkingPresence && h.span.class('sr-only').children('Checking presence…'),
				h.span
					.class('flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-foreground')
					.children(Icon(h, 'Clock3', Clock3, { class: 'lucide-clock3 size-3' }), countdown),
			)

		return Tooltip(h, {
			props: { sideOffset: 6 },
			view: (tooltip) => {
				const content = (label: string) =>
					TooltipContent(h, tooltip, { class: 'px-2 py-1 text-[11px]', children: [label, details] })
				if (!isOwner) {
					return TooltipSpanTrigger(
						tooltip,
						h.span
							.attrs({ role: 'status', tabindex: '0', 'aria-label': 'Multiplayer Prompting active' })
							.class(
								'response-presence flex h-7 w-auto items-center border border-accent bg-accent/10 px-2 focus-visible:outline-2 focus-visible:outline-accent',
							),
					).children(statusContent, content('Multiplayer Prompting active'))
				}
				return TooltipTrigger(
					tooltip,
					Button(h, {
						variant: 'ghost',
						size: 'sm',
						class: 'response-presence h-7 w-auto gap-1.5 border-accent bg-accent/10 px-2 text-accent hover:border-accent hover:bg-accent/20 hover:text-accent normal-case tracking-normal',
					})
						.on('click', MultiplayerPromptingStatusMessage.ClickedManage())
						.attr('aria-label', 'Multiplayer Prompting'),
				).children(
					h.span
						.class('flex min-w-0 items-center gap-1.5')
						.children(
							statusContent,
							Icon(h, 'ChevronDown', ChevronDown, { class: 'size-3 shrink-0 text-accent' }),
						),
					content('Manage Multiplayer Prompting'),
				)
			},
		})
	},
})

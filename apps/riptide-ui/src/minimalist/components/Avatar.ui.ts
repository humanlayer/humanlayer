import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import humanlayerLogo from '@humanlayer/ui/assets/humanlayer-logo.png'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { getInitials } from '@humanlayer/ui/lib/comment-utils'
import { Schema, Stream } from 'effect'

import type { useBrowserAuth } from '@/hooks/use-browser-auth'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import type { OrgMember } from '@/hooks/useOrgMembers'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { type CommentPerson, personName } from '@/minimalist/lib/people'

const DEFAULT_AVATAR_SIZE = 20
const DEFAULT_BYLINE_SIZE = 18

export const AvatarProps = Schema.Struct({
	name: Schema.String,
	src: Schema.optional(Schema.NullOr(Schema.String)),
	size: Schema.optional(Schema.Number),
})
export type AvatarProps = typeof AvatarProps.Type

export const AvatarMessage = UiSchema.TaggedEnum({
	FailedImage: { src: Schema.String },
	LoadedImage: { src: Schema.String },
})
export type AvatarMessage = typeof AvatarMessage.Type

/**
 * A round WorkOS profile picture, with initials until it loads or when it can't.
 * Google-hosted pictures refuse requests that carry a referrer, so none is sent.
 * `Avatar(h, { key?, props: { name, src?, size? } })`; give each one a `key` when a view draws several.
 */
export const Avatar = Html.component({
	name: 'MinimalistAvatar',
	props: AvatarProps,
	model: Schema.Struct({ failed: Schema.NullOr(Schema.String), loaded: Schema.NullOr(Schema.String) }),
	message: AvatarMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({ failed: null, loaded: null }),
	update: {
		FailedImage: ($, { src }) => $.evolve({ failed: src }),
		LoadedImage: ($, { src }) => $.evolve({ loaded: src }),
	},
	view: (h, { failed, loaded }) => {
		const { name, src, size = DEFAULT_AVATAR_SIZE } = h.props
		const showImage = Boolean(src) && failed !== src
		const image = (source: string) => {
			const img = h.img
				.attrs({ src: source, alt: '', referrerpolicy: 'no-referrer' })
				.on('load', () => AvatarMessage.LoadedImage({ src: source }))
				.on('error', () => AvatarMessage.FailedImage({ src: source }))
			return loaded === source ? img.class('loaded') : img
		}
		return h.span
			.class('avatar')
			.style({
				width: `${size}px`,
				height: `${size}px`,
				fontSize: `${Math.max(7, Math.round(size * 0.42))}px`,
			})
			.attrs({ 'aria-hidden': 'true' })
			.children(getInitials(name), showImage && src ? image(src) : null)
	},
})

type AuthUser = ReturnType<typeof useBrowserAuth>['user']

export const WiredUserAvatarProps = Schema.Struct({
	userId: Schema.String,
	size: Schema.optional(Schema.Number),
})

export const WiredUserAvatarMessage = UiSchema.TaggedEnum({
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedUser: { user: opaque<AuthUser>() },
})

/** An org member's avatar by WorkOS user id; your own falls back to your sign-in profile. */
export const WiredUserAvatar = Html.component({
	name: 'WiredUserAvatar',
	props: WiredUserAvatarProps,
	model: Schema.Struct({ members: opaque<OrgMembersState>(), user: opaque<AuthUser>() }),
	message: WiredUserAvatarMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({ members: { membersMap: new Map<string, OrgMember>(), isLoading: true }, user: null }),
	update: {
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedUser: ($, { user }) => $.evolve({ user }),
	},
	subscriptions: () => [
		Subscription.make(
			'org-members',
			orgMembersStream().pipe(Stream.map((members) => WiredUserAvatarMessage.ChangedMembers({ members }))),
		),
		Subscription.make(
			'auth-user',
			browserAuthStream().pipe(Stream.map((auth) => WiredUserAvatarMessage.ChangedUser({ user: auth.user }))),
		),
	],
	view: (h, { members, user }) => {
		const { userId, size } = h.props
		const member = members.membersMap.get(userId)
		const self = user?.id === userId ? user : null
		let name = userId.slice(0, 8)
		if (member) {
			name = personName(userId, member)
		} else if (self) {
			name = personName(userId, {
				firstName: self.firstName ?? undefined,
				lastName: self.lastName ?? undefined,
				email: self.email,
			})
		}
		return h.span
			.attrs({ title: name })
			.class('avatar-wrap')
			.children(Avatar(h, { props: { name, src: member?.profilePictureUrl ?? self?.profilePictureUrl, size } }))
	},
})

/**
 * A comment's author: their avatar and name. The agent's comments stack the HumanLayer logo on the
 * person it works for, and read as "Ada Lovelace's agent".
 * `Byline(h, { key?, name, src?, agent, size? })`; give each one a `key` when a view draws several.
 */
export const Byline = <Msg>(
	h: Html.H<Msg>,
	input: CommentPerson & { readonly key?: string | undefined; readonly size?: number },
) => {
	const { name, src, agent, size = DEFAULT_BYLINE_SIZE } = input
	const avatar = Avatar(h, { key: input.key, props: { name, src, size } })
	return h.span.class('byline').children(
		agent
			? h.span
					.class('avatar-stack')
					.attrs({ title: `${name}'s agent` })
					.children(
						avatar,
						h.span
							.class('avatar agent-mark')
							.style({ width: `${size}px`, height: `${size}px` })
							.attrs({ 'aria-hidden': 'true' })
							.children(h.img.attrs({ src: humanlayerLogo, alt: '' }).class('loaded')),
					)
			: avatar,
		h.b.children(agent ? `${name}'s agent` : name),
	)
}

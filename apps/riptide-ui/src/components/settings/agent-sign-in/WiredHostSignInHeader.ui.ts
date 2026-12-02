import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'

import { hostBlockedMessage } from '@/components/provider-sign-in/provider-sign-in-labels'
import type { ProviderSignInHost } from '@/components/provider-sign-in/ProviderSignInCard.ui'
import { navigate } from '@/effect-ui/router.ui'
import { hostReadiness } from '@/hooks/useProviderLogin.ui'
import { providerLoginHostStream } from '@/hooks/useProviderLogin.ui'

import { SignInHostHeader } from './SignInHost.ui'
import { UpdateCliPopover } from './UpdateCliPopover.ui'

const WiredHostSignInHeaderMessage = UiSchema.TaggedEnum({
	ChangedHost: { host: opaque<ProviderSignInHost>() },
	ClickedOpenDaemonSettings: {},
})

const OpenDaemonSettings = Command.make('app/settings/OpenDaemonSettings', {}, () =>
	navigate({ to: '/settings/daemons' }).pipe(Effect.as(Component.noop)),
)

// A host's header in the sign-in list: its name, and why it cannot sign in while it is offline or its CLI is out of date.
// `WiredHostSignInHeader(h, { props: { hostId, hostName, online } })`.
export const WiredHostSignInHeader = Html.component({
	name: 'WiredHostSignInHeader',
	props: Schema.Struct({
		hostId: Schema.String,
		hostName: Schema.NullOr(Schema.String),
		online: Schema.Boolean,
	}),
	model: Schema.Struct({ host: opaque<ProviderSignInHost>() }),
	message: WiredHostSignInHeaderMessage,
}).make({
	init: () => ({ host: hostReadiness(undefined) }),
	update: {
		ChangedHost: ($, { host }) => $.evolve({ host }),
		ClickedOpenDaemonSettings: ($) => $.run(OpenDaemonSettings.make({})),
	},
	subscriptions: ({ props }) => [
		Subscription.make('host', [props.hostId], ([hostId]) =>
			providerLoginHostStream(hostId).pipe(
				Stream.map((host) => WiredHostSignInHeaderMessage.ChangedHost({ host })),
			),
		),
	],
	view: (h, { host }) => {
		const { hostId, hostName, online } = h.props
		const shortId = hostId.slice(0, 8)
		return SignInHostHeader(h, {
			name: hostName ?? shortId,
			shortId,
			online,
			children: host.state === 'offline' ? [h.span.children('Offline')] : undefined,
			trailing:
				host.state === 'outdated'
					? (parent) => [
							UpdateCliPopover(h, {
								message: hostBlockedMessage(host),
								onOpenDaemonSettings: WiredHostSignInHeaderMessage.ClickedOpenDaemonSettings(),
								parent,
							}),
						]
					: undefined,
		})
	},
})

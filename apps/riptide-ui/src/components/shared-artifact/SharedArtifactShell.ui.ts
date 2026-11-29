import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Effect, Schema, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { navigate, readRouter } from '@/effect-ui/router.ui'
import { browserSignIn } from '@/hooks/use-browser-auth.ui'
import { captureAuthReturnToState, storeAuthReturnTo } from '@/utils/auth-route-state'

export const SharedArtifactShellProps = Schema.Struct({
	title: Schema.optional(Schema.String),
	permission: Schema.optional(Schema.Literals(['view', 'comment'])),
})

const SharedArtifactShellMessage = UiSchema.TaggedEnum({
	ChangedAuth: { signedIn: Schema.Boolean },
	ClickedOpenHumanLayer: {},
	ClickedSignIn: {},
})

const OpenHumanLayer = Command.make('app/shared-artifact/OpenHumanLayer', { args: {} }, () =>
	navigate({ to: '/' }).pipe(Effect.as(Component.noop)),
)

// Remembers where the guest was, then starts the sign-in; a failed sign-in is dropped, as React's `void signIn()` did.
const StartSignIn = Command.make('app/shared-artifact/StartSignIn', { args: {} }, () =>
	Effect.suspend(() => {
		const { pathname, search } = readRouter().state.location
		storeAuthReturnTo(captureAuthReturnToState(pathname, search))
		return browserSignIn()
	}).pipe(
		Effect.catch(() => Effect.void),
		Effect.as(Component.noop),
	),
)

// `SharedArtifactShell(h, { props: { title, permission }, slots: { action, content } })`: the header (title, permission badge, action, sign-in) over the page body.
export const SharedArtifactShell = Html.component({
	name: 'SharedArtifactShell',
	props: SharedArtifactShellProps,
	model: Schema.Struct({ signedIn: Schema.Boolean }),
	message: SharedArtifactShellMessage,
	slots: ['action', 'content'],
}).make({
	init: ($) => $.set({ signedIn: hasBridge(AuthBridge) && Boolean(readBridge(AuthBridge).user) }),
	update: {
		ChangedAuth: ($, { signedIn }) => $.evolve({ signedIn }),
		ClickedOpenHumanLayer: ($) => $.run(OpenHumanLayer.make({})),
		ClickedSignIn: ($) => $.run(StartSignIn.make({})),
	},
	subscriptions: () => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => Boolean(user)),
				Stream.changes,
				Stream.map((signedIn) => SharedArtifactShellMessage.ChangedAuth({ signedIn })),
			),
		),
	],
	view: (h, { signedIn }) => {
		const { title = 'Shared artifact', permission } = h.props
		return h.div
			.class('flex min-h-dvh w-full flex-col bg-background text-foreground')
			.children(
				h.header
					.class('flex min-h-12 items-center justify-between gap-4 border-b border-border px-4 py-2')
					.children(
						h.div
							.class('flex min-w-0 items-center gap-2')
							.children(
								h.span.class('min-w-0 truncate text-sm font-medium').children(title),
								permission !== undefined &&
									Badge(h, { variant: 'outline' }).children(
										permission === 'comment' ? 'Can comment' : 'View only',
									),
							),
						h.div
							.class('flex shrink-0 items-center gap-2')
							.children(
								h.slots.action,
								signedIn
									? Button(h, { variant: 'outline', size: 'sm' })
											.on('click', SharedArtifactShellMessage.ClickedOpenHumanLayer())
											.children('Open HumanLayer')
									: Button(h, { variant: 'outline', size: 'sm' })
											.on('click', SharedArtifactShellMessage.ClickedSignIn())
											.children('Sign in'),
							),
					),
				h.main.class('flex min-h-0 flex-1').children(h.slots.content),
			)
	},
})

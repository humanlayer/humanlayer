import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { eq } from '@tanstack/db'
import { Schema, Stream } from 'effect'

import { inAppSignInProviderStream } from '@/components/onboarding/agent-setup/AgentFailureDetails.ui'
import type { ProviderSignInProvider } from '@/components/provider-sign-in/ProviderSignInCard.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { localHostIdStream, readLocalHostIdState } from '@/hooks/use-colocated.ui'
import { isAttachedSessionsOnly } from '@/lib/daemon-version'

import { SignInHost } from './SignInHost.ui'
import { WiredHostAgentSignInRow } from './WiredHostAgentSignInRow.ui'
import { WiredHostSignInHeader } from './WiredHostSignInHeader.ui'

const ProviderLiteral = Schema.Literals(['claude', 'codex'])

// Online hosts sync for the whole org, so keep only the current user's hosts.
const userHostsStream = (userId: string | null) =>
	syncLiveQueryStream((q, { onlineHostsCollection }) => {
		if (!userId) {
			return undefined
		}
		return q
			.from({ hosts: onlineHostsCollection })
			.where(({ hosts }) => eq(hosts.user_id, userId))
			.select(({ hosts }) => ({
				hostId: hosts.host_id,
				hostName: hosts.host_name,
				status: hosts.status,
				capabilities: hosts.capabilities,
			}))
	}).pipe(Stream.map((read) => read.data ?? []))

type UserHost = Stream.Success<ReturnType<typeof userHostsStream>>[number]

const WiredOtherHostsSignInMessage = UiSchema.TaggedEnum({
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
	ChangedLocalHostId: { localHostId: Schema.NullOr(Schema.String) },
	ChangedClaudeProvider: { provider: Schema.NullOr(ProviderLiteral) },
	ChangedCodexProvider: { provider: Schema.NullOr(ProviderLiteral) },
	ChangedHosts: { hosts: opaque<ReadonlyArray<UserHost>>() },
})

const userIdNow = (): string | null => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

/**
 * The sign-in list of the user's other hosts: each online host's agents with their sign-in cells, offline ones dimmed.
 * Draws nothing while no in-app sign-in is on or there is no other host. Draw it as `WiredOtherHostsSignIn(h, { props: {} })`.
 */
export const WiredOtherHostsSignIn = Html.component({
	name: 'WiredOtherHostsSignIn',
	props: Schema.Struct({}),
	model: Schema.Struct({
		userId: Schema.NullOr(Schema.String),
		localHostId: Schema.NullOr(Schema.String),
		claudeProvider: Schema.NullOr(ProviderLiteral),
		codexProvider: Schema.NullOr(ProviderLiteral),
		hosts: opaque<ReadonlyArray<UserHost>>(),
	}),
	message: WiredOtherHostsSignInMessage,
	restore: false,
}).make({
	init: () => ({
		userId: userIdNow(),
		localHostId: readLocalHostIdState().localHostId,
		claudeProvider: null,
		codexProvider: null,
		hosts: [],
	}),
	update: {
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		ChangedLocalHostId: ($, { localHostId }) => $.evolve({ localHostId }),
		ChangedClaudeProvider: ($, { provider }) => $.evolve({ claudeProvider: provider }),
		ChangedCodexProvider: ($, { provider }) => $.evolve({ codexProvider: provider }),
		ChangedHosts: ($, { hosts }) => $.evolve({ hosts }),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => WiredOtherHostsSignInMessage.ChangedUserId({ userId })),
			),
		),
		Subscription.make(
			'local-host-id',
			localHostIdStream().pipe(
				Stream.map((localHostId) => WiredOtherHostsSignInMessage.ChangedLocalHostId({ localHostId })),
			),
		),
		Subscription.make(
			'claude-sign-in',
			inAppSignInProviderStream('claude').pipe(
				Stream.map((provider) => WiredOtherHostsSignInMessage.ChangedClaudeProvider({ provider })),
			),
		),
		Subscription.make(
			'codex-sign-in',
			inAppSignInProviderStream('codex').pipe(
				Stream.map((provider) => WiredOtherHostsSignInMessage.ChangedCodexProvider({ provider })),
			),
		),
		Subscription.make('hosts', [model.userId], ([userId]) =>
			userHostsStream(userId).pipe(Stream.map((hosts) => WiredOtherHostsSignInMessage.ChangedHosts({ hosts }))),
		),
	],
	view: (h, model) => {
		const { localHostId } = model
		const providers = [model.claudeProvider, model.codexProvider].filter(
			(provider): provider is ProviderSignInProvider => provider !== null,
		)
		const otherHosts = model.hosts
			// A pi host cannot run a sign-in.
			.filter((host) => host.hostId !== localHostId && !isAttachedSessionsOnly(host))
			.sort((a, b) => Number(b.status === 'online') - Number(a.status === 'online'))

		if (providers.length === 0 || otherHosts.length === 0) {
			return h.text('')
		}

		return h.div.class('space-y-3').children(
			h.div
				.class('flex flex-wrap items-baseline gap-x-3')
				.children(
					h.h2
						.class('text-xs uppercase tracking-wider text-foreground')
						.children(`${localHostId === null ? 'Hosts' : 'Other hosts'} · ${otherHosts.length}`),
					h.p
						.class('text-xs text-muted-foreground')
						.children('HumanLayer shows sign-ins started here. It cannot check these hosts yet.'),
				),
			h.div.class('space-y-4').children(
				otherHosts.map((host) => {
					const online = host.status === 'online'
					return SignInHost(h, { dimmed: !online })
						.key(host.hostId)
						.children(
							WiredHostSignInHeader(h, {
								key: host.hostId,
								props: { hostId: host.hostId, hostName: host.hostName, online },
							}),
							online
								? providers.map((provider) =>
										WiredHostAgentSignInRow(h, {
											key: `${host.hostId}-${provider}`,
											props: { hostId: host.hostId, provider },
										}),
									)
								: null,
						)
				}),
			),
		)
	},
})

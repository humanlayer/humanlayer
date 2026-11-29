import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ProviderSignInCard } from '../ProviderSignInCard.ui'
import { ProviderSignInTerminalFallback } from '../ProviderSignInTerminalFallback.ui'

export const ProviderSignInCardPairVariant = Schema.Literals([
	'not-signed-in',
	'no-host',
	'outdated-host',
	'starting',
	'awaiting-code',
	'checking-code',
	'wrong-code',
	'device-code',
	'signed-in',
	'failed',
	'inline',
	'terminal-fallback',
])

const claudeUrl = 'https://claude.ai/oauth/authorize?code=true'

const requestOf = (fields: {
	status: 'requested' | 'awaiting_approval' | 'succeeded' | 'failed' | 'cancelled'
	url?: string | null
	userCode?: string | null
	submittedCode?: string | null
	error?: string | null
	accountLabel?: string | null
}) => ({
	id: 'req-1',
	status: fields.status,
	url: fields.url ?? null,
	userCode: fields.userCode ?? null,
	submittedCode: fields.submittedCode ?? null,
	error: fields.error ?? null,
	accountLabel: fields.accountLabel ?? null,
})

export const ProviderSignInCardPairDemo = Html.component({
	name: 'ProviderSignInCardPairDemo',
	props: Schema.Struct({ variant: ProviderSignInCardPairVariant }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const variant = h.props.variant
		const onEmit = {
			RequestedSignIn: () => undefined,
			RequestedCancel: () => undefined,
			RequestedSubmitCode: () => undefined,
			RequestedOpenUrl: () => undefined,
			RequestedOpenDaemonSettings: () => undefined,
		}
		const base = {
			provider: 'claude',
			variant: 'card',
			host: { state: 'ready' },
			isStarting: false,
			request: null,
		} as const
		switch (variant) {
			case 'not-signed-in':
				return ProviderSignInCard(h, { props: base, onEmit })
			case 'no-host':
				return ProviderSignInCard(h, { props: { ...base, host: { state: 'offline' } }, onEmit })
			case 'outdated-host':
				return ProviderSignInCard(h, {
					props: { ...base, host: { state: 'outdated', daemonVersion: '0.31.173-dev.0' } },
					onEmit,
				})
			case 'starting':
				return ProviderSignInCard(h, {
					props: { ...base, request: requestOf({ status: 'requested' }) },
					onEmit,
				})
			case 'awaiting-code':
				return ProviderSignInCard(h, {
					props: { ...base, request: requestOf({ status: 'awaiting_approval', url: claudeUrl }) },
					onEmit,
				})
			case 'checking-code':
				return ProviderSignInCard(h, {
					props: {
						...base,
						request: requestOf({ status: 'awaiting_approval', url: claudeUrl, submittedCode: 'abc123' }),
					},
					onEmit,
				})
			case 'wrong-code':
				return ProviderSignInCard(h, {
					props: {
						...base,
						request: requestOf({
							status: 'awaiting_approval',
							url: claudeUrl,
							error: 'Could not sign in to Claude. The code was incomplete. Copy the full code and try again.',
						}),
					},
					onEmit,
				})
			case 'device-code':
				return ProviderSignInCard(h, {
					props: {
						...base,
						provider: 'codex',
						request: requestOf({
							status: 'awaiting_approval',
							url: 'https://auth.openai.com/codex/device',
							userCode: 'K7PQ-M3XZ',
						}),
					},
					onEmit,
				})
			case 'signed-in':
				return ProviderSignInCard(h, {
					props: {
						...base,
						request: requestOf({
							status: 'succeeded',
							accountLabel: 'Signed in as dev@example.com · max plan',
						}),
					},
					onEmit,
				})
			case 'failed':
				return ProviderSignInCard(h, {
					props: {
						...base,
						request: requestOf({
							status: 'failed',
							error: 'Sign-in timed out. Start again when you are ready.',
						}),
					},
					onEmit,
				})
			case 'inline':
				return ProviderSignInCard(h, {
					props: {
						...base,
						variant: 'inline',
						request: requestOf({ status: 'awaiting_approval', url: claudeUrl }),
					},
					onEmit,
				})
			case 'terminal-fallback':
				return ProviderSignInCard(h, {
					props: { ...base, hasChildren: true },
					onEmit,
					slots: { children: ProviderSignInTerminalFallback(h, { provider: 'claude' }) },
				})
		}
	},
})

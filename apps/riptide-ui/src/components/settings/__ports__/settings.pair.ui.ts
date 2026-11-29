import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { CheckButton } from '../agent-sign-in/CheckButton.ui'
import {
	SignInAgentRow,
	SignInHost,
	SignInHostHeader,
	SignInRowActions,
	SignInRowDetail,
	SignInRowStatus,
} from '../agent-sign-in/SignInHost.ui'
import { HostDeleteDialog } from '../HostDeleteDialog.ui'
import { LocalDaemonStopDialog } from '../LocalDaemonStopDialog.ui'
import { PersonalAccessTokenRevokeDialog } from '../PersonalAccessTokenRevokeDialog.ui'

export const SettingsDialogDemo = Html.component({
	name: 'SettingsDialogDemo',
	props: Schema.Struct({
		which: Schema.Literals(['host', 'daemon', 'token']),
		pending: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const pending = h.props.pending === true
		if (h.props.which === 'host') {
			return HostDeleteDialog(h, {
				props: { open: true, displayName: 'mac-mini', isPending: pending, onConfirm: async () => {} },
				onEmit: { RequestedClose: () => undefined, Confirmed: () => undefined },
			})
		}
		if (h.props.which === 'daemon') {
			return LocalDaemonStopDialog(h, {
				props: { open: true, onConfirm: async () => {} },
				onEmit: { RequestedClose: () => undefined },
			})
		}
		return PersonalAccessTokenRevokeDialog(h, {
			props: { open: true, tokenName: 'ci-token', isPending: pending },
			onEmit: { RequestedClose: () => undefined, Confirmed: () => undefined },
		})
	},
})

const SignInDemoMessage = UiSchema.TaggedEnum({ ClickedCheck: {} })

export const SettingsSignInDemo = Html.component({
	name: 'SettingsSignInDemo',
	props: Schema.Struct({ online: Schema.Boolean, checking: Schema.Boolean }),
	model: Schema.Struct({}),
	message: SignInDemoMessage,
}).make({
	init: () => ({}),
	update: { ClickedCheck: ($) => $.model },
	view: (h) => {
		const { online, checking } = h.props
		return h.div.class('grid gap-px p-4').children(
			SignInHost(h, { dimmed: !online }).children(
				SignInHostHeader(h, {
					name: 'Mac mini',
					shortId: 'a1b2c3',
					online,
					isThisComputer: online,
					children: [
						CheckButton(h, {
							isChecking: checking,
							primary: true,
							onClick: SignInDemoMessage.ClickedCheck(),
							children: ['Check all'],
						}),
					],
				}),
				SignInAgentRow(h, {
					name: 'Claude Code',
					children: [
						SignInRowStatus(h, {
							label: 'Signed in',
							tone: 'ready',
							children: [h.span.children('Version 2.0.1')],
						}),
						SignInRowActions(h).children(
							CheckButton(h, {
								isChecking: checking,
								onClick: SignInDemoMessage.ClickedCheck(),
								children: ['Recheck'],
							}),
						),
					],
				}),
				SignInAgentRow(h, {
					name: 'Codex',
					children: [
						SignInRowStatus(h, { label: 'Sign-in failed', tone: 'failed' }),
						SignInRowActions(h),
						SignInRowDetail(h).children(h.p.children('Run codex login on this host.')),
					],
				}),
				SignInAgentRow(h, {
					name: 'Gemini',
					children: [
						SignInRowStatus(h, { label: 'Checking', tone: 'active' }),
						SignInRowActions(h),
						SignInRowStatus(h, { label: 'Not checked', tone: 'idle' }),
					],
				}),
			),
		)
	},
})

import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { KeyboardShortcut } from '@humanlayer/ui/components/keyboard-shortcut.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema, Stream } from 'effect'
import { MessageCircle, TriangleAlert } from 'lucide'

import { hotkeyScopeStream, hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { useCodingAgentSetupStore } from '@/hooks/stores/codingAgentSetupStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import type { CodingAgentSetupTarget, CodingAgentSetupVariant } from '@/lib/coding-agent-setup'

import { CodelayerDefaultsDisclosure } from './CodelayerDefaultsDisclosure.ui'
import { SetupCommandList } from './provider-sign-in/SetupCommandList.ui'
import { WiredProviderSignInCard } from './provider-sign-in/WiredProviderSignInCard.ui'

export function getHostInstruction(
	signInProvider: CodingAgentSetupVariant['signInProvider'],
	host: { name: string; isColocated: boolean },
): string {
	if (signInProvider) {
		return host.isColocated
			? 'This computer runs the sign-in and keeps the credentials.'
			: `${host.name} runs the sign-in and keeps the credentials.`
	}
	return host.isColocated
		? 'Run these commands on this computer before starting a session.'
		: `Run these commands on ${host.name}. That daemon host will run this session.`
}

const CodingAgentSetupDialogMessage = UiSchema.TaggedEnum({
	ChangedOpen: { isOpen: Schema.Boolean },
	ChangedTarget: { target: opaque<CodingAgentSetupTarget | null>() },
	ChangedLaunchGuard: { isLaunchGuard: Schema.Boolean },
	ChangedClaudeInAppSignIn: { enabled: Schema.Boolean },
	ChangedCodexInAppSignIn: { enabled: Schema.Boolean },
	ToggledDontShowAgain: { checked: Schema.Boolean },
	RequestedContinue: {},
	RequestedCancel: {},
})
const Msg = CodingAgentSetupDialogMessage

// `handleContinue`: remember the choice when asked, run the launch guard's continuation, close.
const ContinueSetup = Command.make(
	'app/coding-agent-setup/ContinueSetup',
	{ args: { acknowledge: Schema.Boolean } },
	({ acknowledge }) =>
		Effect.sync(() => {
			const setup = useCodingAgentSetupStore.getState()
			if (acknowledge && setup.target !== null) {
				useSettingsStore
					.getState()
					.setCodingAgentSetupAcknowledged(setup.target.host.id, setup.target.variant.id, true)
			}
			setup.onContinue?.()
			setup.close()
		}).pipe(Effect.as(Component.noop)),
)

// `handleCancel`.
const CancelSetup = Command.make('app/coding-agent-setup/CancelSetup', { args: {} }, () =>
	Effect.sync(() => {
		useCodingAgentSetupStore.getState().onCancel?.()
		useCodingAgentSetupStore.getState().close()
	}).pipe(Effect.as(Component.noop)),
)

const SCOPES = [HOTKEY_SCOPES.CODELAYER_SETUP_DIALOG]

const continueShortcut = () =>
	typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('mac') ? '⌘+ENTER' : 'Ctrl+ENTER'

// The coding agent setup dialog the footer mounts: open while `useCodingAgentSetupStore` says so, with the target (host and
// variant) it shows. It has no trigger, so the dialog is drawn in place and the component draws nothing while it is closed.
// Draw it as `CodingAgentSetupDialog(h, { props: {} })`.
export const CodingAgentSetupDialog = Html.component({
	name: 'CodingAgentSetupDialog',
	props: Schema.Struct({}),
	model: Schema.Struct({
		isOpen: Schema.Boolean,
		target: opaque<CodingAgentSetupTarget | null>(),
		// `onContinue !== undefined`: the dialog is a launch guard, so it offers "don't show again".
		isLaunchGuard: Schema.Boolean,
		// `useInAppSignInProvider(provider)`: the provider's in-app sign-in experiment flag, read for both providers.
		claudeInAppSignIn: Schema.Boolean,
		codexInAppSignIn: Schema.Boolean,
		dontShowAgain: Schema.Boolean,
	}),
	message: CodingAgentSetupDialogMessage,
	restore: false,
}).make({
	init: () => {
		const setup = useCodingAgentSetupStore.getState()
		const settings = useSettingsStore.getState()
		return {
			isOpen: setup.isOpen,
			target: setup.target,
			isLaunchGuard: setup.onContinue !== undefined,
			claudeInAppSignIn: settings.claudeInAppSignInEnabled,
			codexInAppSignIn: settings.codexInAppSignInEnabled,
			dontShowAgain: false,
		}
	},
	update: {
		ChangedOpen: ($, { isOpen }) => $.evolve({ isOpen }),
		ChangedTarget: ($, { target }) => $.evolve({ target }),
		ChangedLaunchGuard: ($, { isLaunchGuard }) => $.evolve({ isLaunchGuard }),
		ChangedClaudeInAppSignIn: ($, { enabled }) => $.evolve({ claudeInAppSignIn: enabled }),
		ChangedCodexInAppSignIn: ($, { enabled }) => $.evolve({ codexInAppSignIn: enabled }),
		ToggledDontShowAgain: ($, { checked }) => $.evolve({ dontShowAgain: checked }),
		RequestedContinue: ($) =>
			$.evolve({ dontShowAgain: false }).run(
				ContinueSetup.make({ acknowledge: $.model.dontShowAgain && $.model.target !== null }),
			),
		RequestedCancel: ($) => $.evolve({ dontShowAgain: false }).run(CancelSetup.make({})),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'open',
			zustandStream(useCodingAgentSetupStore, (state) => state.isOpen).pipe(
				Stream.map((isOpen) => Msg.ChangedOpen({ isOpen })),
			),
		),
		Subscription.make(
			'target',
			zustandStream(useCodingAgentSetupStore, (state) => state.target).pipe(
				Stream.map((target) => Msg.ChangedTarget({ target })),
			),
		),
		Subscription.make(
			'launch-guard',
			zustandStream(useCodingAgentSetupStore, (state) => state.onContinue !== undefined).pipe(
				Stream.map((isLaunchGuard) => Msg.ChangedLaunchGuard({ isLaunchGuard })),
			),
		),
		Subscription.make(
			'claude-in-app-sign-in',
			zustandStream(useSettingsStore, (state) => state.claudeInAppSignInEnabled).pipe(
				Stream.map((enabled) => Msg.ChangedClaudeInAppSignIn({ enabled })),
			),
		),
		Subscription.make(
			'codex-in-app-sign-in',
			zustandStream(useSettingsStore, (state) => state.codexInAppSignInEnabled).pipe(
				Stream.map((enabled) => Msg.ChangedCodexInAppSignIn({ enabled })),
			),
		),
		model.isOpen &&
			model.target !== null &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.CODELAYER_SETUP_DIALOG,
					rootScopeDisabled: true,
					componentName: 'CodingAgentSetupDialog',
				}),
			),
		model.isOpen &&
			Subscription.make(
				'continue',
				hotkeyStream('mod+enter', {
					enableOnFormTags: true,
					scopes: SCOPES,
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => Msg.RequestedContinue())),
			),
		model.isOpen &&
			Subscription.make(
				'cancel',
				hotkeyStream('escape', {
					enableOnFormTags: true,
					scopes: SCOPES,
					preventDefault: true,
					stopPropagation: true,
				}).pipe(Stream.map(() => Msg.RequestedCancel())),
			),
	],
	view: (h, model) => {
		const { target } = model
		if (target === null) {
			return h.text('')
		}
		const { host, variant } = target
		const enabledProvider =
			variant.signInProvider === 'claude' && model.claudeInAppSignIn
				? 'claude'
				: variant.signInProvider === 'codex' && model.codexInAppSignIn
					? 'codex'
					: null
		const hostInstruction = getHostInstruction(enabledProvider, host)
		const checkboxId = `dont-show-coding-agent-setup-${variant.id}`

		return Dialog(h, {
			props: { open: model.isOpen, finalFocus: false },
			onEmit: {
				RequestedOpen: () => undefined,
				// onEscapeKeyDown and onPointerDownOutside preventDefault: the Escape hotkey and the buttons cancel.
				RequestedClose: ({ reason }) =>
					reason === 'escape-key' || reason === 'outside-press' ? undefined : Msg.RequestedCancel(),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: 'overflow-hidden',
					style: { width: 'min(92%, 42rem)', maxWidth: 'min(92%, 42rem)' },
					children: [
						DialogHeader(h).children(
							DialogTitle(h, dialog, {
								class: 'flex items-center gap-2 text-[var(--terminal-warning)] text-base font-bold',
							}).children(Icon(h, 'TriangleAlert', TriangleAlert, { class: 'h-4 w-4' }), variant.title),
							DialogDescription(h, dialog).children(variant.description),
						),
						h.div.class('space-y-4').children(
							h.div.class('space-y-2').children(
								h.p.class('text-sm text-muted-foreground').children(hostInstruction),
								enabledProvider
									? WiredProviderSignInCard(h, {
											props: {
												hostId: host.id,
												provider: enabledProvider,
												variant: 'card',
												hasChildren: true,
											},
											onEmit: { SignedIn: () => Msg.RequestedContinue() },
											slots: {
												children: h.details.class('text-xs text-muted-foreground').children(
													h.summary
														.class('cursor-pointer hover:text-foreground')
														.children('Use the terminal instead'),
													h.div.class('mt-2').children(
														SetupCommandList(h, {
															props: { commands: variant.setupCommands },
														}),
													),
												),
											},
										})
									: SetupCommandList(h, { props: { commands: variant.setupCommands } }),
							),
							variant.provider === 'codex' && CodelayerDefaultsDisclosure(h, { props: {} }),
							h.a
								.attrs({
									href: 'https://humanlayer.com/discord',
									target: '_blank',
									rel: 'noopener noreferrer',
								})
								.class('flex items-center gap-2 text-sm text-accent hover:underline')
								.children(
									Icon(h, 'MessageCircle', MessageCircle, { class: 'h-4 w-4' }),
									'Report coding agent issues in Discord',
								),
							model.isLaunchGuard &&
								h.div.class('flex items-center gap-2').children(
									Checkbox(h, {
										key: 'dont-show-again',
										id: checkboxId,
										checked: model.dontShowAgain,
										onCheckedChange: (checked) => Msg.ToggledDontShowAgain({ checked }),
									}),
									Label(h, { class: 'cursor-pointer text-muted-foreground text-sm' })
										.attr('for', checkboxId)
										.children(
											"Don't show this again for ",
											variant.providerName,
											' on ',
											host.name,
										),
								),
						),
						DialogFooter(h).children(
							Button(h, { variant: 'secondary' })
								.on('click', Msg.RequestedCancel())
								.children('Cancel', KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children('Esc')),
							Button(h, {
								variant: 'outline',
								class: 'border-[var(--terminal-warning)] text-[var(--terminal-warning)] hover:bg-[var(--terminal-warning)] hover:text-background focus-visible:border-[var(--terminal-warning)] focus-visible:ring-[var(--terminal-warning)]/50',
							})
								.on('click', Msg.RequestedContinue())
								.children(
									variant.continueLabel,
									KeyboardShortcut(h, { size: 'xs', class: 'ml-1' }).children(continueShortcut()),
								),
						),
					],
				}) ?? h.text(''),
		})
	},
})

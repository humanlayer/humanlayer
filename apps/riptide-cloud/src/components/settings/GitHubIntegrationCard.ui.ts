import { UiSchema, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Alert, AlertDescription, AlertTitle } from '@humanlayer/ui/components/alert.ui'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Separator } from '@humanlayer/ui/components/separator.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { Check, CircleCheck, Copy, ExternalLink, Link2, LoaderCircle, Plus, ShieldCheck, TriangleAlert } from 'lucide'

import type { GitHubCallbackResult } from '@/lib/settings-search'

/** Product docs setup guide for GitHub, matching the Jira/Linear/Slack "Setup guide" links. */
const GITHUB_INTEGRATION_DOCS_URL = 'https://docs.humanlayer.com/guide/github-integration'

const PAYOFFS = [
	{ title: 'Live checks', body: 'Send failing checks to the agent.' },
	{ title: 'Review and merge', body: 'Threads, changes requested, merge, draft, close' },
	{ title: 'Tasks from issues', body: 'Start a task from an issue; artifacts link back.' },
] as const

const CallbackResultSchema = Schema.Literals(['connected', 'unclaimed', 'invalid_link', 'conflict', 'unavailable'])

// Fails to compile if the schema drifts from the search param's values.
const _callbackResultsMatch: GitHubCallbackResult = '' as typeof CallbackResultSchema.Type
void _callbackResultsMatch

export const GitHubIntegrationCardProps = Schema.Struct({
	/** True when at least one installation is connected; drives the connected vs. disconnected layout. */
	connected: Schema.Boolean,
	enabled: Schema.Boolean,
	loading: Schema.optional(Schema.Boolean),
	installLinkPending: Schema.optional(Schema.Boolean),
	callbackResult: Schema.optional(CallbackResultSchema),
	defaultConsentOpen: Schema.optional(Schema.Boolean),
})

export const GitHubIntegrationCardEvents = UiSchema.TaggedEnum({
	ContinuedInstall: {},
	CopiedInstallLink: {},
	ChangedEnabled: { enabled: Schema.Boolean },
})

const GitHubIntegrationCardMessage = UiSchema.TaggedEnum({
	OpenedConsent: {},
	ChangedConsentOpen: { open: Schema.Boolean },
	ClickedCopyInstallLink: {},
	ClickedContinueInstall: {},
	ToggledEnabled: { enabled: Schema.Boolean },
})

const callbackMessage = (result: GitHubCallbackResult) => {
	switch (result) {
		case 'connected':
			return {
				title: 'GitHub connected',
				description: 'The installed repositories are ready to use.',
				tone: 'success',
			}
		case 'unclaimed':
			return {
				title: 'Action required',
				description:
					'GitHub did not return the organization claim. Ask a HumanLayer admin to generate a new install link.',
				tone: 'warning',
			}
		case 'invalid_link':
			return {
				title: 'Install link expired',
				description: 'Generate a new single-use install link and try again.',
				tone: 'warning',
			}
		case 'conflict':
			return {
				title: 'Installation already connected',
				description: 'This GitHub installation belongs to another HumanLayer organization.',
				tone: 'warning',
			}
		case 'unavailable':
			return {
				title: 'GitHub connection unavailable',
				description: 'Nothing was connected. Please try again.',
				tone: 'warning',
			}
	}
}

// `GitHubIntegrationCard(h, { props, onEmit: { ContinuedInstall, CopiedInstallLink, ChangedEnabled }, slots: { children } })`.
// `children` (the connection rows) is placed only in the connected layout.
export const GitHubIntegrationCard = Html.component({
	name: 'GitHubIntegrationCard',
	props: GitHubIntegrationCardProps,
	model: Schema.Struct({ consentOpen: Schema.Boolean }),
	message: GitHubIntegrationCardMessage,
	events: GitHubIntegrationCardEvents,
	slots: ['children'],
}).make({
	init: ({ props }) => ({ consentOpen: props.defaultConsentOpen ?? false }),
	update: {
		OpenedConsent: ($) => $.evolve({ consentOpen: true }),
		ChangedConsentOpen: ($, { open }) => $.evolve({ consentOpen: open }),
		ClickedCopyInstallLink: ($) => $.emit(GitHubIntegrationCardEvents.CopiedInstallLink()),
		ClickedContinueInstall: ($) => $.emit(GitHubIntegrationCardEvents.ContinuedInstall()),
		ToggledEnabled: ($, { enabled }) => $.emit(GitHubIntegrationCardEvents.ChangedEnabled({ enabled })),
	},
	view: (h, model) => {
		const { connected, enabled, loading = false, installLinkPending = false, callbackResult } = h.props
		const callback = callbackResult ? callbackMessage(callbackResult) : undefined

		const body = () => {
			if (loading) {
				return h.div
					.class('flex items-center gap-2 text-sm text-muted-foreground')
					.children(
						Icon(h, 'LoaderCircle', LoaderCircle, { class: 'size-4 animate-spin' }),
						' Loading GitHub connection…',
					)
			}
			if (connected) {
				return h.div.class('space-y-4').children(
					h.div.class('flex items-center justify-between gap-4').children(
						h.div
							.class('space-y-1')
							.children(
								Label(h, { class: 'text-sm' })
									.attr('for', 'github-integration-enabled')
									.children('Enable GitHub Integration'),
								h.p
									.class('text-sm text-muted-foreground')
									.children('Allow users to create tasks from GitHub issues.'),
							),
						Switch(h, {
							checked: enabled,
							onCheckedChange: (checked) =>
								GitHubIntegrationCardMessage.ToggledEnabled({ enabled: checked }),
						}).attr('id', 'github-integration-enabled'),
					),
					Separator(h),
					h.div.class('space-y-3').children(h.slots.children),
					Button(h, { variant: 'outline', size: 'sm' })
						.on('click', GitHubIntegrationCardMessage.OpenedConsent())
						.children(Icon(h, 'Plus', Plus, { class: 'mr-2 size-4' }), ' Add another installation'),
				)
			}
			return h.div.class('space-y-4').children(
				h.ul.class('grid gap-2 sm:grid-cols-3').children(
					...PAYOFFS.map((payoff) =>
						h.li
							.key(payoff.title)
							.class('space-y-1 border p-3 text-xs text-muted-foreground')
							.children(
								Icon(h, 'Check', Check, { class: 'size-3.5 text-[var(--terminal-success)]' }),
								h.p.class('font-medium text-foreground').children(payoff.title),
								h.p.children(payoff.body),
							),
					),
				),
				h.div.class('flex flex-wrap items-center gap-3').children(
					Button(h, { variant: 'outline' })
						.on('click', GitHubIntegrationCardMessage.OpenedConsent())
						.children(Icon(h, 'Link2', Link2, { class: 'mr-2 size-4' }), ' Connect GitHub'),
					h.span
						.class('text-xs text-muted-foreground')
						.children('installs the HumanLayer GitHub App · you choose the repositories'),
				),
			)
		}

		return h.div
			.class('space-y-4')
			.attr('aria-busy', String(loading || installLinkPending))
			.children(
				h.div.class('space-y-1').children(
					h.div.class('flex items-center justify-between gap-3').children(
						h.div
							.class('flex items-center gap-2')
							.children(
								Label(h, { class: 'text-sm font-medium' }).children('GitHub'),
								connected
									? Badge(h, { class: 'gap-1' }).children(
											Icon(h, 'CircleCheck', CircleCheck, { class: 'size-3' }),
											' Connected',
										)
									: undefined,
							),
						Button(h, {
							variant: 'link',
							class: 'h-auto p-0 text-sm',
							element: h.a.attrs({
								href: GITHUB_INTEGRATION_DOCS_URL,
								target: '_blank',
								rel: 'noreferrer',
							}),
						}).children(
							'Setup guide',
							Icon(h, 'ExternalLink', ExternalLink, { class: 'ml-1 h-3.5 w-3.5' }),
						),
					),
					h.p
						.class('text-sm text-muted-foreground')
						.children(
							connected
								? 'Import issues from repositories selected during installation.'
								: 'The agent can read and act on your pull requests, with live updates in the session.',
						),
				),
				callback
					? Alert(h, { variant: callback.tone === 'warning' ? 'destructive' : 'default' }).children(
							callback.tone === 'warning'
								? Icon(h, 'TriangleAlert', TriangleAlert)
								: Icon(h, 'CircleCheck', CircleCheck),
							AlertTitle(h).children(callback.title),
							AlertDescription(h).children(callback.description),
						)
					: undefined,
				body(),
				Dialog(h, {
					props: { open: model.consentOpen },
					onEmit: {
						RequestedOpen: () => GitHubIntegrationCardMessage.ChangedConsentOpen({ open: true }),
						RequestedClose: () => GitHubIntegrationCardMessage.ChangedConsentOpen({ open: false }),
					},
					view: (dialog) =>
						DialogContent(h, dialog, {
							children: [
								DialogHeader(h).children(
									DialogTitle(h, dialog).children('Connect a GitHub installation'),
									DialogDescription(h, dialog).children(
										'GitHub will ask an administrator to choose repositories and approve these app permissions.',
									),
								),
								h.div.class('space-y-3 py-2 text-sm').children(
									h.div.class('flex gap-3 rounded-md border p-3').children(
										Icon(h, 'ShieldCheck', ShieldCheck, {
											class: 'mt-0.5 size-4 shrink-0',
										}),
										h.div.children(
											h.p.class('font-medium').children('Repository contents'),
											h.p
												.class('text-muted-foreground')
												.children('Clone repositories and prepare future worktree changes.'),
										),
									),
									h.div.class('flex gap-3 rounded-md border p-3').children(
										Icon(h, 'ShieldCheck', ShieldCheck, {
											class: 'mt-0.5 size-4 shrink-0',
										}),
										h.div.children(
											h.p.class('font-medium').children('Issues and pull requests'),
											h.p
												.class('text-muted-foreground')
												.children(
													'Read ticket context and add HumanLayer links in later workflows.',
												),
										),
									),
									h.p
										.class('text-xs text-muted-foreground')
										.children(
											'The install link is single-use and expires after seven days. Copy it when a different person administers GitHub.',
										),
								),
								DialogFooter(h, { class: 'sm:justify-between' }).children(
									Button(h, { variant: 'outline' })
										.disabled(installLinkPending)
										.on('click', GitHubIntegrationCardMessage.ClickedCopyInstallLink())
										.children(
											installLinkPending
												? Icon(h, 'LoaderCircle', LoaderCircle, {
														class: 'mr-2 size-4 animate-spin',
													})
												: Icon(h, 'Copy', Copy, { class: 'mr-2 size-4' }),
											'Copy handoff link',
										),
									Button(h)
										.disabled(installLinkPending)
										.on('click', GitHubIntegrationCardMessage.ClickedContinueInstall())
										.children(
											'Continue to GitHub ',
											Icon(h, 'ExternalLink', ExternalLink, { class: 'ml-2 size-4' }),
										),
								),
							],
						}) ?? View.text(''),
				}),
			)
	},
})

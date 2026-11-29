import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { ExternalLink, ShieldCheck } from 'lucide'

// `onOpenExternal` is sent for a click on the link, whose default navigation is always cancelled (every caller's handler did).
export const GitHubPermissionPrompt = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly isAdmin: boolean
		/** Undefined when the build has no cloud origin; onOpenExternal then says so. */
		readonly settingsUrl: string | undefined
		readonly onOpenExternal: NoInfer<Msg>
	},
) =>
	h.div
		.class('p-2')
		.attr('data-testid', 'github-permission-prompt')
		.children(
			h.div.class('rounded-lg border border-dashed border-muted-foreground/25 px-4 py-3').children(
				h.div.class('flex items-start gap-3').children(
					h.div
						.class('mt-0.5 rounded-md bg-muted p-2')
						.children(Icon(h, 'ShieldCheck', ShieldCheck, { class: 'size-4 text-muted-foreground' })),
					h.div.class('flex-1 space-y-1.5').children(
						h.p.class('text-sm font-medium').children('GitHub needs the Checks permission'),
						h.p
							.class('text-xs text-muted-foreground')
							.children(
								input.isAdmin
									? 'The HumanLayer GitHub App was installed with insufficient scopes - re-install the app to allow access to PR check statuses.'
									: 'Ask your admin to reinstall the github integration to approve the new scopes.',
							),
						input.isAdmin
							? h.a
									.attr('href', input.settingsUrl)
									.on('click', input.onOpenExternal, { preventDefault: true })
									.class(
										'inline-flex items-center gap-1 pt-0.5 text-xs text-accent transition-colors hover:text-accent/80',
									)
									.children(
										'Open settings',
										Icon(h, 'ExternalLink', ExternalLink, { class: 'size-3' }),
									)
							: null,
					),
				),
			),
		)

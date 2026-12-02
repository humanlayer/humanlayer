import type { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { ExternalLink, Github } from 'lucide'

/**
 * `disabled`: the organization turned the integration off; `not_connected`: no GitHub App
 * installation is active; `repositories_without_app`: the installation is active but covers none of
 * the repositories the scope works in.
 */
export type GitHubConnectReason = 'disabled' | 'not_connected' | 'repositories_without_app'

export interface GitHubConnectCopy {
	readonly title: string
	/** Used in place of `title` once more than one repository is named. */
	readonly titlePlural?: string
	/** Null where the title, the repositories and the button already say it. */
	readonly admin: string | null
	readonly member: string
	readonly action: string | null
	/** False where the button is already the way to settings. */
	readonly settingsLink: boolean
}

export const COPY: Record<GitHubConnectReason, GitHubConnectCopy> = {
	not_connected: {
		title: 'Connect GitHub to create and manage pull requests',
		admin: 'Installs the HumanLayer GitHub App. Opens in your browser.',
		member: 'Only organization admins can connect GitHub.',
		action: 'Connect GitHub',
		settingsLink: true,
	},
	disabled: {
		title: 'GitHub is not connected for this organization',
		admin: 'Turn the GitHub integration on in settings to see pull requests and their checks here.',
		member: 'Ask your admin to turn the GitHub integration on in settings to see pull requests and their checks here.',
		action: null,
		settingsLink: true,
	},
	repositories_without_app: {
		title: 'HumanLayer was not granted access to this repository',
		titlePlural: 'HumanLayer was not granted access to these repositories',
		admin: 'Grant the GitHub App access to see pull requests here.',
		member: 'Ask an admin to grant the GitHub App access to see pull requests here.',
		action: 'Open settings',
		settingsLink: false,
	},
}

// `onOpenExternal` is sent for a click on the settings link, whose default navigation is always cancelled (every caller's handler did).
export const GitHubConnectPrompt = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly reason: GitHubConnectReason
		readonly isAdmin: boolean
		/** Undefined when the build has no cloud origin; onOpenExternal then says so. */
		readonly settingsUrl: string | undefined
		/** The repositories the reason is about; listed under the description when there are any. */
		readonly repositories?: readonly string[] | undefined
		readonly onOpenExternal: NoInfer<Msg>
		readonly onAction: NoInfer<Msg>
	},
) => {
	const { reason, isAdmin, settingsUrl, repositories } = input
	const copy = COPY[reason]
	const title = copy.titlePlural && (repositories?.length ?? 0) > 1 ? copy.titlePlural : copy.title
	const description = isAdmin ? copy.admin : copy.member
	return h.div
		.class('p-2')
		.attr('data-testid', 'github-connect-prompt')
		.children(
			h.div.class('rounded-lg border border-dashed border-muted-foreground/25 px-4 py-3').children(
				h.div.class('flex items-start gap-3').children(
					h.div
						.class('mt-0.5 rounded-md bg-muted p-2')
						.children(Icon(h, 'Github', Github, { class: 'size-4 text-muted-foreground' })),
					h.div.class('flex-1 space-y-1.5').children(
						h.p.class('text-sm font-medium').children(title),
						description ? h.p.class('text-xs text-muted-foreground').children(description) : null,
						repositories && repositories.length > 0
							? h.ul
									.class('space-y-0.5 pt-0.5')
									.attr('data-testid', 'github-prompt-repositories')
									.children(
										repositories.map((repository) =>
											h.li
												.key(repository)
												.class('truncate font-mono text-xs text-foreground')
												.children(repository),
										),
									)
							: null,
						isAdmin
							? h.div.class('flex flex-wrap items-center gap-3 pt-1').children(
									copy.action
										? Button(h, { size: 'xs', variant: 'outline' })
												.on('click', input.onAction)
												.children(copy.action)
										: null,
									copy.settingsLink
										? h.a
												.attr('href', settingsUrl)
												.on('click', input.onOpenExternal, { preventDefault: true })
												.class(
													'inline-flex items-center gap-1 text-xs text-accent transition-colors hover:text-accent/80',
												)
												.children(
													'Open settings',
													Icon(h, 'ExternalLink', ExternalLink, { class: 'size-3' }),
												)
										: null,
								)
							: null,
					),
				),
			),
		)
}

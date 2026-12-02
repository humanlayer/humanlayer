import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import type { WorkspaceTreeNode } from '@humanlayer/ui/components/workspace-tab-pure.ui'
import { WorkspaceTabPure } from '@humanlayer/ui/components/workspace-tab-pure.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Effect } from 'effect'
import { Monitor } from 'lucide'
import { toast } from 'sonner'

import { WorkspaceSetupRepoSuffix } from '@/components/task-detail/WorkspaceSetupCard.ui'
import { workspaceOwnerDisplay } from '@/components/workspace-owner-display'
import type { OrgMember } from '@/hooks/useOrgMembers.ui'
import type { WorkspaceHostGroup } from '@/lib/workspace-host-groups'

const withTrailingSlash = (path: string) => (path.endsWith('/') ? path : `${path}/`)

// What `useCopyToClipboard` does without `navigator.clipboard`, or when it rejects.
const oldSchoolCopy = (text: string) => {
	const tempTextArea = document.createElement('textarea')
	tempTextArea.value = text
	document.body.appendChild(tempTextArea)
	tempTextArea.select()
	document.execCommand('copy')
	document.body.removeChild(tempTextArea)
}

// `onCopyNode`'s body, for the Command the caller runs: the clipboard write (or its old-school fallback), and the toast
// that shows at once, as the click handler's `void copyToClipboard(...)` then `toast.success` did.
export const copyWorkspaceDirectory = (node: WorkspaceTreeNode): Effect.Effect<void> =>
	Effect.sync(() => {
		toast.success('Workspace directory copied to clipboard')
	}).pipe(
		Effect.andThen(
			Effect.tryPromise(() => {
				if (navigator.clipboard?.writeText === undefined) {
					return Promise.reject(new Error('writeText not supported'))
				}
				return navigator.clipboard.writeText(node.label)
			}),
		),
		Effect.catchCause(() =>
			Effect.sync(() => {
				oldSchoolCopy(node.label)
			}),
		),
	)

// What `useAuth().user` gave the section: the signed-in user's id and picture.
export interface WorkspaceCurrentUser {
	readonly id: string
	readonly profilePictureUrl?: string | null | undefined
}

export interface SidebarWidgetWorkspaceInput<Msg> {
	readonly hosts: readonly WorkspaceHostGroup[]
	// `useOrgMembers().membersMap` (`orgMembersStream` in a Subscription).
	readonly membersMap: ReadonlyMap<string, OrgMember>
	// `useAuth().user` (`bridgeStream(AuthBridge)` in a Subscription).
	readonly currentUser?: WorkspaceCurrentUser | null | undefined
	// The message the copy button on a host's workspace root row sends; run `copyWorkspaceDirectory(node)` for it.
	readonly onCopyNode: (node: WorkspaceTreeNode) => Msg
	readonly renderHostAction?: ((hostId: string) => View.Content<Msg, never> | undefined) | undefined
	// The content under a repo that is being set up (`workspaceSetupContent`).
	readonly children?: ((hostId: string, localPath: string) => View.Content<Msg, never> | undefined) | undefined
}

const WorkspaceHostSection = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly host: WorkspaceHostGroup
		readonly member: OrgMember | undefined
		readonly profilePictureUrl: string | undefined
		readonly hostAction: View.Content<Msg, never> | undefined
		readonly onCopyNode: (node: WorkspaceTreeNode) => Msg
		readonly children: SidebarWidgetWorkspaceInput<Msg>['children']
	},
) => {
	const { host, member, profilePictureUrl, hostAction, children } = input
	const hostLabel = host.hostName?.trim() || `Host ${host.hostId.slice(0, 6)}`
	const owner = workspaceOwnerDisplay(member, host.userId, profilePictureUrl)
	const nodes: WorkspaceTreeNode[] = [
		{
			id: 'workspace-root',
			label: withTrailingSlash(host.workspaceView.workspaceBaseDirectory),
			kind: 'root',
		},
		...host.workspaceView.repos.map<WorkspaceTreeNode>((repo) => ({
			id: `repo:${repo.localPath}`,
			label: withTrailingSlash(repo.relativePath),
			description: repo.description,
			primary: repo.primary,
			kind: 'repo',
		})),
	]
	const rawState = JSON.stringify(
		host.setupRow
			? {
					host: { id: host.hostId, name: host.hostName, userId: host.userId },
					workspace: host.workspaceView,
					setup: host.setupRow,
				}
			: {
					host: { id: host.hostId, name: host.hostName, userId: host.userId },
					workspace: host.workspaceView,
				},
		(_key, value) => (typeof value === 'bigint' ? value.toString() : value),
		2,
	)
	const localPathByNodeId = new Map(
		host.workspaceView.repos.map((repo) => [`repo:${repo.localPath}`, repo.localPath]),
	)

	return h.section
		.key(host.hostId)
		.attr('aria-label', `Workspace for ${hostLabel}`)
		.class('min-w-0')
		.children(
			h.header.class('flex items-center gap-2.5 border border-border/70 bg-muted/30 px-2.5 py-2').children(
				Avatar(h, {
					key: host.hostId,
					props: { src: owner.profilePictureUrl ?? '' },
					view: (avatar) =>
						AvatarRoot(h, avatar, { class: 'size-7 shrink-0 border border-border' })
							.attr('title', owner.name)
							.children(
								AvatarImage(h, avatar, { alt: owner.name }),
								AvatarFallback(h, avatar, { class: 'text-xs' })?.children(owner.initials),
							),
				}),
				Icon(h, 'Monitor', Monitor, { class: 'size-4 shrink-0 text-accent', strokeWidth: 1.5 }),
				h.div
					.class('min-w-0 flex-1')
					.children(
						h.div.class('truncate font-mono text-xs font-medium text-foreground').children(hostLabel),
					),
				hostAction,
				h.code
					.class('shrink-0 text-xs text-muted-foreground')
					.attr('title', host.hostId)
					.children(host.hostId.slice(0, 6)),
			),
			!host.configured
				? h.div
						.class('border-x border-b border-border/70 px-3 py-2 text-xs text-muted-foreground')
						.children(
							'No workspace has been configured for this task on this host. The paths below are planned and will be created after repository locations are provided.',
						)
				: null,
			h.div.class('ml-[13px] border-l border-border/70 pb-1 pl-3 pt-3').children(
				WorkspaceTabPure(h, {
					key: host.hostId,
					nodes,
					rawState,
					onCopyNode: input.onCopyNode,
					renderRepoSuffix: (node) => {
						const localPath = localPathByNodeId.get(node.id)
						return host.setupRow && localPath
							? (WorkspaceSetupRepoSuffix(h, { row: host.setupRow, localPath }) ?? undefined)
							: undefined
					},
					renderRepoDetails: (node) => {
						if (!host.setupRow || !children) {
							return undefined
						}
						const localPath = localPathByNodeId.get(node.id)
						if (!localPath) {
							return undefined
						}
						const repo = host.setupRow.workspace_setup_state.repos.find(
							(candidate) => candidate.localPath === localPath,
						)
						if (!repo) {
							return undefined
						}
						const active = repo.status !== 'done' && repo.status !== 'setup_requested'
						const failed = host.setupRow.error?.localPath === localPath
						return active || failed ? children(host.hostId, localPath) : undefined
					},
					class: 'h-auto shrink-0',
				}),
			),
		)
}

// The Workspace tab of the sidebar widget: one section per host. A view function, because the React component's
// children and `renderHostAction` render props return the caller's content, and its hooks are the caller's reads.
// Call: `SidebarWidgetWorkspace(h, { hosts, membersMap, currentUser, onCopyNode: (node) => Msg, renderHostAction?, children? })`.
export const SidebarWidgetWorkspace = <Msg>(h: Html.H<Msg>, input: SidebarWidgetWorkspaceInput<Msg>) => {
	const { currentUser } = input
	return h.div.class('flex h-full min-h-0 min-w-0 flex-col gap-4 overflow-x-hidden overflow-y-auto').children(
		input.hosts.map((host) => {
			const ownerUserId = host.userId ?? (host.isCurrentUserHost ? (currentUser?.id ?? undefined) : undefined)
			const member = ownerUserId ? input.membersMap.get(ownerUserId) : undefined
			return WorkspaceHostSection(h, {
				host,
				member,
				profilePictureUrl:
					member?.profilePictureUrl ??
					(ownerUserId === currentUser?.id ? (currentUser?.profilePictureUrl ?? undefined) : undefined),
				hostAction: input.renderHostAction?.(host.hostId),
				onCopyNode: input.onCopyNode,
				children: input.children,
			})
		}),
	)
}

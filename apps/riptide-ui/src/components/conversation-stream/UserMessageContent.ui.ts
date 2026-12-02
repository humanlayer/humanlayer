import type { Html } from '@effect/ui/html'
import { Avatar, AvatarFallback, AvatarImage, AvatarRoot } from '@humanlayer/ui/components/avatar.ui'
import type { ConversationSender } from '@humanlayer/ui/components/conversation-stream'

import { getArtifactDisplayName, TASK_ARTIFACT_MENTION_PATTERN } from '@/lib/task-artifact-path'

import { MarkdownRenderer } from '../MarkdownRenderer.ui'

export function shortenArtifactMentions(content: string): string {
	return content.replace(
		TASK_ARTIFACT_MENTION_PATTERN,
		(_mention, path: string) => `@${getArtifactDisplayName(path)}`,
	)
}

/**
 * A user's message, with the sender's avatar and name when there is one. Draw it as
 * `UserMessageContent(h, { key?, content, sender, truncate?, sessionTaskId, onOpenArtifact?: (artifactId) => msg })`.
 * `sessionTaskId` is `use(SessionDetailContext)?.session.task_id` and `onOpenArtifact` is the artifact panel's
 * `handleArtifactClick`: the markdown renderer reads both from the caller now. Give each one in a view a `key`.
 */
export const UserMessageContent = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly content: string
		readonly sender: ConversationSender | undefined
		readonly truncate?: boolean | undefined
		readonly sessionTaskId: string | null
		readonly onOpenArtifact?: ((artifactId: string) => NoInfer<Msg> | undefined) | undefined
	},
) => {
	const { content, sender, truncate = false, sessionTaskId, onOpenArtifact } = input
	const renderedContent = truncate
		? h.div.class('line-clamp-2 whitespace-pre-wrap').children(shortenArtifactMentions(content.trim()))
		: MarkdownRenderer(h, {
				key: input.key,
				props: {
					content,
					preserveSingleLineBreaks: true,
					preserveXmlTags: true,
					artifactMentions: true,
					sessionTaskId,
				},
				onEmit:
					onOpenArtifact === undefined
						? undefined
						: { RequestedOpenArtifact: ({ artifactId }) => onOpenArtifact(artifactId) },
			})

	return h.div.class('text-sm whitespace-pre-wrap break-words').children(
		sender
			? h.div
					.class('flex items-start gap-2')
					.attr('data-testid', 'message-sender-layout')
					.children(
						Avatar(h, {
							key: input.key === undefined ? 'sender-avatar' : `${input.key}-sender-avatar`,
							props: { src: sender.profilePictureUrl },
							view: (avatar) =>
								AvatarRoot(h, avatar, { class: 'size-5 shrink-0' })
									.attr('title', sender.displayName)
									.children(
										AvatarImage(h, avatar, { alt: sender.displayName }),
										AvatarFallback(h, avatar, { class: 'text-[9px]' })?.children(sender.initials),
									),
						}),
						h.div
							.class('min-w-0 flex-1')
							.children(
								h.div
									.class(
										'flex h-5 items-center text-xs font-medium leading-none text-muted-foreground',
									)
									.attr('data-testid', 'message-sender-name')
									.children(sender.displayName),
								renderedContent,
							),
					)
			: renderedContent,
	)
}

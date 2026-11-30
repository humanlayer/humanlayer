import type { Html } from '@effect/ui/html'

import { MarkdownRenderer } from '../MarkdownRenderer.ui'

// What the thinking tags and the empty thinking text turn into, as the React body did before it drew anything.
const displayContentOf = (content: string, isThinking: boolean | undefined): string => {
	let displayContent = content
	if (content.startsWith('<thinking>')) {
		const endTag = content.indexOf('</thinking>')
		if (endTag !== -1) {
			displayContent = content.slice(endTag + 11).trim()
		}
	}
	if (isThinking && !displayContent.trim()) {
		displayContent = 'thinking'
	}
	return displayContent
}

/**
 * The assistant's markdown body. Draw it as
 * `AssistantMessageContent(h, { key?, content, isThinking?, streaming?, sessionTaskId, onOpenArtifact?: (artifactId) => msg })`.
 * `sessionTaskId` is `use(SessionDetailContext)?.session.task_id` and `onOpenArtifact` is the artifact panel's
 * `handleArtifactClick`: the markdown renderer reads both from the caller now. Give each one in a view a `key`.
 */
export const AssistantMessageContent = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly content: string
		readonly isThinking?: boolean | undefined
		readonly streaming?: boolean | undefined
		readonly sessionTaskId: string | null
		readonly onOpenArtifact?: ((artifactId: string) => NoInfer<Msg> | undefined) | undefined
	},
) => {
	const onOpenArtifact = input.onOpenArtifact
	return h.div
		.class(
			input.isThinking
				? 'text-sm [&_p]:mb-0 [&_ul]:mb-2 [&_ol]:mb-2 [&_pre]:mb-2 text-muted-foreground italic'
				: 'text-sm [&_p]:mb-0 [&_ul]:mb-2 [&_ol]:mb-2 [&_pre]:mb-2',
		)
		.children(
			MarkdownRenderer(h, {
				key: input.key,
				props: {
					content: displayContentOf(input.content, input.isThinking),
					preserveSingleLineBreaks: true,
					preserveXmlTags: true,
					streaming: input.streaming,
					sessionTaskId: input.sessionTaskId,
				},
				onEmit:
					onOpenArtifact === undefined
						? undefined
						: { RequestedOpenArtifact: ({ artifactId }) => onOpenArtifact(artifactId) },
			}),
		)
}

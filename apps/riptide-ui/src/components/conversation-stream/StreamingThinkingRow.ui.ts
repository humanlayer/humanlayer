import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { EventIcon } from '@humanlayer/ui/components/conversation-stream/event-icon.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import type { RiptideStreamDB } from '@/collections/stream'
import { smoothAccumulatedThinkingContentStream } from '@/hooks/useSmoothAccumulatedTextContent.ui'

import { AssistantMessageContent } from './AssistantMessageContent.ui'

export const StreamingThinkingRowProps = Schema.Struct({
	conversationEventId: Schema.String,
	db: opaque<RiptideStreamDB>(),
	messageSeq: Schema.Number,
	blockSeq: Schema.Number,
	// `use(SessionDetailContext)?.session.task_id`: the markdown renderer reads it from the caller now.
	sessionTaskId: Schema.NullOr(Schema.String),
})

export const StreamingThinkingRowEvents = UiSchema.TaggedEnum({
	RequestedOpenArtifact: { artifactId: Schema.String },
})

const StreamingThinkingRowMessage = UiSchema.TaggedEnum({
	RevealedContent: { content: Schema.String },
	RequestedOpenArtifactFromMarkdown: { artifactId: Schema.String },
})

/**
 * The assistant thinking block that is still streaming in, revealed at a smoothed pace. Draws nothing until the first
 * text is revealed. Draw it as `StreamingThinkingRow(h, { key, props: { conversationEventId, db, messageSeq, blockSeq,
 * sessionTaskId }, onEmit: { RequestedOpenArtifact: ({ artifactId }) => msg } })`. A row's Model starts over when
 * the event id changes, so key each row by it.
 */
export const StreamingThinkingRow = Html.component({
	name: 'StreamingThinkingRow',
	props: StreamingThinkingRowProps,
	model: Schema.Struct({ content: Schema.String }),
	message: StreamingThinkingRowMessage,
	events: StreamingThinkingRowEvents,
	restore: false,
}).make({
	init: () => ({ content: '' }),
	update: {
		RevealedContent: ($, { content }) => $.evolve({ content }),
		RequestedOpenArtifactFromMarkdown: ($, { artifactId }) =>
			$.emit(StreamingThinkingRowEvents.RequestedOpenArtifact({ artifactId })),
	},
	subscriptions: ({ props }) => [
		// The hook's effect depended on the event id: the stream starts with '', which resets the content.
		Subscription.make('smooth-thinking', [props.conversationEventId], ([conversationEventId]) =>
			smoothAccumulatedThinkingContentStream(conversationEventId, props.db).pipe(
				Stream.map((content) => StreamingThinkingRowMessage.RevealedContent({ content })),
			),
		),
	],
	view: (h, model) => {
		if (!model.content) {
			return h.text('')
		}
		return h.div
			.class('group p-4 transition-colors duration-200 border-l-2 relative border-l-transparent')
			.children(
				h.div.class('flex items-start gap-4').children(
					h.div.class('flex-1 min-w-0').children(
						h.div.class('flex items-baseline gap-2').children(
							h.span.class('text-sm align-middle relative top-[1px] text-muted-foreground').children(
								EventIcon(h, {
									type: 'thinking',
									role: 'assistant',
									size: 'md',
									isThinking: true,
								}),
							),
							h.div.class('flex-1 min-w-0 opacity-90').children(
								AssistantMessageContent(h, {
									content: model.content,
									isThinking: true,
									streaming: true,
									sessionTaskId: h.props.sessionTaskId,
									onOpenArtifact: (artifactId) =>
										StreamingThinkingRowMessage.RequestedOpenArtifactFromMarkdown({
											artifactId,
										}),
								}),
							),
						),
					),
				),
			)
	},
})

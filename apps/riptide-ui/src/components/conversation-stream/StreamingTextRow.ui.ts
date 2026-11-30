import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { EventIcon } from '@humanlayer/ui/components/conversation-stream/event-icon.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import type { RiptideStreamDB } from '@/collections/stream'
import { smoothAccumulatedTextContentStream } from '@/hooks/useSmoothAccumulatedTextContent.ui'

import { AssistantMessageContent } from './AssistantMessageContent.ui'

export const StreamingTextRowProps = Schema.Struct({
	conversationEventId: Schema.String,
	db: opaque<RiptideStreamDB>(),
	messageSeq: Schema.Number,
	blockSeq: Schema.Number,
	// `use(SessionDetailContext)?.session.task_id`: the markdown renderer reads it from the caller now.
	sessionTaskId: Schema.NullOr(Schema.String),
})

export const StreamingTextRowEvents = UiSchema.TaggedEnum({ RequestedOpenArtifact: { artifactId: Schema.String } })

const StreamingTextRowMessage = UiSchema.TaggedEnum({
	RevealedContent: { content: Schema.String },
	RequestedOpenArtifactFromMarkdown: { artifactId: Schema.String },
})

/**
 * The assistant text block that is still streaming in, revealed at a smoothed pace. Draws nothing until the first
 * text is revealed. Draw it as `StreamingTextRow(h, { key, props: { conversationEventId, db, messageSeq, blockSeq,
 * sessionTaskId }, onEmit: { RequestedOpenArtifact: ({ artifactId }) => msg } })`. A row's Model starts over when
 * the event id changes, so key each row by it.
 */
export const StreamingTextRow = Html.component({
	name: 'StreamingTextRow',
	props: StreamingTextRowProps,
	model: Schema.Struct({ content: Schema.String }),
	message: StreamingTextRowMessage,
	events: StreamingTextRowEvents,
	restore: false,
}).make({
	init: () => ({ content: '' }),
	update: {
		RevealedContent: ($, { content }) => $.evolve({ content }),
		RequestedOpenArtifactFromMarkdown: ($, { artifactId }) =>
			$.emit(StreamingTextRowEvents.RequestedOpenArtifact({ artifactId })),
	},
	subscriptions: ({ props }) => [
		// The hook's effect depended on the event id: the stream starts with '', which resets the content.
		Subscription.make('smooth-text', [props.conversationEventId], ([conversationEventId]) =>
			smoothAccumulatedTextContentStream(conversationEventId, props.db).pipe(
				Stream.map((content) => StreamingTextRowMessage.RevealedContent({ content })),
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
							h.span
								.class('text-sm align-middle relative top-[1px] text-accent')
								.children(EventIcon(h, { type: 'message', role: 'assistant', size: 'md' })),
							h.div.class('flex-1 min-w-0 opacity-90').children(
								AssistantMessageContent(h, {
									content: model.content,
									isThinking: false,
									streaming: true,
									sessionTaskId: h.props.sessionTaskId,
									onOpenArtifact: (artifactId) =>
										StreamingTextRowMessage.RequestedOpenArtifactFromMarkdown({ artifactId }),
								}),
							),
						),
					),
				),
			)
	},
})

import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ConversationSender } from '@humanlayer/ui/components/conversation-stream'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import { AssistantMessageContent } from '../AssistantMessageContent.ui'
import { UserMessageContent } from '../UserMessageContent.ui'

const DemoMessage = UiSchema.TaggedEnum({ OpenedArtifact: { artifactId: Schema.String } })

// The two message bodies of the conversation, drawn through the ported view functions.
export const AssistantMessageContentDemo = Html.component({
	name: 'AssistantMessageContentDemo',
	props: Schema.Struct({
		content: Schema.String,
		isThinking: Schema.optional(Schema.Boolean),
		streaming: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { OpenedArtifact: ($) => $.model },
	view: (h) =>
		AssistantMessageContent(h, {
			key: 'content',
			content: h.props.content,
			isThinking: h.props.isThinking,
			streaming: h.props.streaming,
			sessionTaskId: null,
			onOpenArtifact: (artifactId) => DemoMessage.OpenedArtifact({ artifactId }),
		}),
})

export const UserMessageContentDemo = Html.component({
	name: 'UserMessageContentDemo',
	props: Schema.Struct({
		content: Schema.String,
		sender: opaque<ConversationSender | undefined>(),
		truncate: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: { OpenedArtifact: ($) => $.model },
	view: (h) =>
		UserMessageContent(h, {
			key: 'content',
			content: h.props.content,
			sender: h.props.sender,
			truncate: h.props.truncate,
			sessionTaskId: null,
			onOpenArtifact: (artifactId) => DemoMessage.OpenedArtifact({ artifactId }),
		}),
})

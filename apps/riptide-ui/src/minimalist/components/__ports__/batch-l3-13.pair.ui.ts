import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { Attachment } from '@/minimalist/lib/use-attachments'

import { AttachmentChips } from '../ComposerControls.ui'

const Message = UiSchema.TaggedEnum({ ClickedRetry: {}, ClickedRemove: {} })

// The chips as Composer draws them: a view function, so a component hosts it here.
export const AttachmentChipsDemo = Html.component({
	name: 'AttachmentChipsDemo',
	props: Schema.Struct({ files: Schema.Array(opaque<Attachment>()), disabled: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Message,
}).make({
	init: () => ({}),
	update: { ClickedRetry: ($) => $.model, ClickedRemove: ($) => $.model },
	view: (h) =>
		AttachmentChips(h, {
			files: h.props.files,
			disabled: h.props.disabled,
			onRetry: () => Message.ClickedRetry(),
			onRemove: () => Message.ClickedRemove(),
		}),
})

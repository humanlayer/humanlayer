import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { LauncherAttachmentChipsProps } from '../prompt/launcher-attachment-types'
import { LauncherAttachmentChips } from '../prompt/LauncherAttachmentChips.ui'

const DemoMessage = UiSchema.TaggedEnum({ ClickedRemoveTicket: {}, ClickedRemoveFile: { fileName: Schema.String } })

export const LauncherAttachmentChipsDemo = Html.component({
	name: 'LauncherAttachmentChipsDemo',
	props: Schema.Struct({
		chips: opaque<
			Pick<LauncherAttachmentChipsProps, 'ticket' | 'attachments' | 'uploadingFileNames' | 'disabled'>
		>(),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	init: () => ({}),
	update: {
		ClickedRemoveTicket: ($) => $.model,
		ClickedRemoveFile: ($) => $.model,
	},
	view: (h) =>
		LauncherAttachmentChips(h, {
			...h.props.chips,
			onRemoveTicket: DemoMessage.ClickedRemoveTicket(),
			onRemoveFile: (fileName) => DemoMessage.ClickedRemoveFile({ fileName }),
		}) ?? h.div.class('contents'),
})

import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { HostRenameControl } from '../SessionInfoBar.ui'

const HostRenameDemoMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	ChangedValue: { value: Schema.String },
	ClickedRename: {},
	ClickedSave: {},
})

// What a consumer of `HostRenameControl` does: it owns the open state and the draft, and turns each action into its own message.
export const HostRenameDemo = Html.component({
	name: 'HostRenameDemo',
	props: Schema.Struct({ initialOpen: Schema.Boolean }),
	model: Schema.Struct({ open: Schema.Boolean, value: Schema.String }),
	message: HostRenameDemoMessage,
}).make({
	init: ($) => ({ open: $.props.initialOpen, value: $.props.initialOpen ? 'dev-box' : '' }),
	update: {
		ChangedOpen: ($, { open }) => $.evolve({ open }),
		ChangedValue: ($, { value }) => $.evolve({ value }),
		ClickedRename: ($) => $.evolve({ open: true, value: 'dev-box' }),
		ClickedSave: ($) => $.evolve({ open: false }),
	},
	view: (h, model) =>
		HostRenameControl(h, {
			key: 'rename',
			triggerId: 'host-rename-demo-trigger',
			parent: h.span.class('inline-flex min-w-0 items-center gap-2'),
			after: [h.span.class('text-xs').children('badge')],
			hostDisplayName: 'dev-box (a1b2c3)',
			renameOpen: model.open,
			renameValue: model.value,
			onOpenRename: HostRenameDemoMessage.ClickedRename(),
			onOpenChange: (open) => HostRenameDemoMessage.ChangedOpen({ open }),
			onRenameValueChange: (value) => HostRenameDemoMessage.ChangedValue({ value }),
			onSaveRename: HostRenameDemoMessage.ClickedSave(),
		}) ?? h.text(''),
})

import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { MoreHorizontal } from 'lucide'

import { Dialog } from '../Dialog.ui'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../Menu.ui'

const DialogDemoMessage = UiSchema.TaggedEnum({ RequestedCloseDialog: {}, SubmittedDialog: {} })

// The text dialog's markup (TextDialog.tsx), drawn through the ported Dialog.
export const DialogDemo = Html.component({
	name: 'DialogDemo',
	props: Schema.Struct({ busy: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: DialogDemoMessage,
}).make({
	init: () => ({ open: true }),
	update: {
		RequestedCloseDialog: ($) => $.evolve({ open: false }),
		SubmittedDialog: ($) => $.model,
	},
	view: (h, model) => {
		if (!model.open) {
			return h.text('')
		}
		const { busy, error } = h.props
		return Dialog(h, {
			title: 'Rename task',
			description: 'Pick a name that says what the task is for.',
			busy,
			error,
			onClose: DialogDemoMessage.RequestedCloseDialog(),
			onSubmit: DialogDemoMessage.SubmittedDialog(),
			children: [
				h.input.attrs({ 'aria-label': 'Rename task' }).value('Fix the login redirect').disabled(busy),
				h.div.class('dialog-actions').children(
					h.button
						.attrs({ type: 'button' })
						.class('btn')
						.disabled(busy)
						.on('click', DialogDemoMessage.RequestedCloseDialog())
						.children('Cancel'),
					h.button
						.attrs({ type: 'submit' })
						.class('btn primary')
						.disabled(busy)
						.children(busy ? 'Saving…' : 'Save'),
				),
			],
		})
	},
})

const MenuDemoMessage = UiSchema.TaggedEnum({
	ClickedMore: {},
	RequestedCloseMenu: {},
	PickedItem: {},
})

// A trigger and the menu it opens, as ProjectList's row menu draws them.
export const MenuDemo = Html.component({
	name: 'MenuDemo',
	props: Schema.Struct({
		placement: Schema.Literals(['above-start', 'below-start', 'below-end', 'above-end']),
	}),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: MenuDemoMessage,
}).make({
	init: () => ({ open: true }),
	update: {
		ClickedMore: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		PickedItem: ($) => $.evolve({ open: false }),
	},
	view: (h, model) => {
		const triggerId = h.id('more')
		return h.div.class('demo-menu-host').children(
			h.button
				.attrs({ id: triggerId, type: 'button', title: 'More', 'aria-label': 'More for Acme' })
				.on('click', MenuDemoMessage.ClickedMore())
				.children(Icon(h, 'MoreHorizontal', MoreHorizontal, { class: 'i sm', strokeWidth: 1.6 })),
			Menu(h, {
				props: { anchorId: triggerId, open: model.open, placement: h.props.placement, width: 220 },
				onEmit: { RequestedClose: () => MenuDemoMessage.RequestedCloseMenu() },
				slots: {
					body: [
						MenuLabel(h).children('Project'),
						MenuItem(h, { label: 'New task in project', onSelect: MenuDemoMessage.PickedItem() }),
						MenuItem(h, {
							label: 'Archive project',
							detail: 'Workspaces on your hosts are kept',
							onSelect: MenuDemoMessage.PickedItem(),
						}),
						MenuSeparator(h),
						MenuItem(h, {
							label: 'Pinned',
							checked: true,
							kbd: '⇧⌘P',
							onSelect: MenuDemoMessage.PickedItem(),
						}),
						MenuItem(h, { label: 'Unavailable', disabled: true }),
					],
				},
			}),
		)
	},
})

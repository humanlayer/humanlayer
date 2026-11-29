import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
} from '@humanlayer/ui/components/input-group.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Schema } from 'effect'
import { Trash2 } from 'lucide'

export const DomainInputRowProps = Schema.Struct({
	initialValue: Schema.String,
	disabled: Schema.optional(Schema.Boolean),
	error: Schema.optional(Schema.String),
})

export const DomainInputRowEvents = UiSchema.TaggedEnum({
	ChangedValue: { value: Schema.String },
	RequestedRemove: {},
})

const DomainInputRowMessage = UiSchema.TaggedEnum({
	UpdatedValue: { value: Schema.String },
	ClickedRemove: {},
})

// The row owns the text it shows: the host writes a controlled value back a frame after a keystroke, and the caller's
// state arrives through React a tick later, so a prop-driven value would drop fast typing. The caller keeps its own
// copy from `ChangedValue` and keys the row by the field's identity.
export const DomainInputRow = Html.component({
	name: 'DomainInputRow',
	props: DomainInputRowProps,
	model: Schema.Struct({ value: Schema.String }),
	message: DomainInputRowMessage,
	events: DomainInputRowEvents,
}).make({
	init: ($) => ({ value: $.props.initialValue }),
	update: {
		UpdatedValue: ($, { value }) => $.evolve({ value }).emit(DomainInputRowEvents.ChangedValue({ value })),
		ClickedRemove: ($) => $.emit(DomainInputRowEvents.RequestedRemove()),
	},
	view: (h, model) => {
		const { disabled, error } = h.props
		return InputGroup(h).children(
			InputGroupInput(h)
				.value(model.value)
				.on('input', ({ value: next }) => DomainInputRowMessage.UpdatedValue({ value: next }))
				.attr('placeholder', 'example.com')
				.disabled(disabled === true)
				.attr('aria-invalid', String(!!error)),
			InputGroupAddon(h, { align: 'inline-end' }).children(
				InputGroupButton(h, {
					type: 'button',
					variant: 'ghost',
					size: 'icon-xs',
					class: 'text-destructive hover:bg-destructive hover:text-background',
				})
					.disabled(disabled === true)
					.attr('aria-label', 'Remove domain')
					.on('click', DomainInputRowMessage.ClickedRemove())
					.children(Icon(h, 'Trash2', Trash2, { class: 'size-4' })),
			),
		)
	},
})

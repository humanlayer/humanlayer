import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { DirectorySearchInputWithFilesystem } from '../DirectorySearchInputWithFilesystem.ui'

const DirectorySearchDemoMessage = UiSchema.TaggedEnum({
	RequestedValue: { value: Schema.String },
})

// The parent of the port: it holds the value, as the React parents do with `value` and `onChange`.
export const DirectorySearchDemo = Html.component({
	name: 'DirectorySearchDemo',
	props: Schema.Struct({
		initialValue: Schema.String,
		recentDirectories: Schema.Array(Schema.String),
		disabled: Schema.Boolean,
	}),
	model: Schema.Struct({ value: Schema.String }),
	message: DirectorySearchDemoMessage,
}).make({
	init: ($) => ({ value: $.props.initialValue }),
	update: {
		RequestedValue: ($, { value }) => $.evolve({ value }),
	},
	view: (h, model) =>
		DirectorySearchInputWithFilesystem(h, {
			props: {
				value: model.value,
				recentDirectories: h.props.recentDirectories,
				disabled: h.props.disabled,
				ariaLabel: 'Directory',
			},
			onEmit: {
				RequestedValue: ({ value }) => DirectorySearchDemoMessage.RequestedValue({ value }),
				Confirmed: () => undefined,
				Validated: () => undefined,
			},
		}),
})

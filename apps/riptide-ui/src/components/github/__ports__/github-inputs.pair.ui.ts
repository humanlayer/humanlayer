import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { GitHubIssueInput } from '../../GitHubIssueInput.ui'
import { GitHubRepositoryPicker } from '../../GitHubRepositoryPicker.ui'

const IssueMessage = UiSchema.TaggedEnum({ UpdatedValue: { value: Schema.String } })
const PickerMessage = UiSchema.TaggedEnum({ PickedRepository: { repositoryId: Schema.String } })

export const GitHubIssueInputDemo = Html.component({
	name: 'GitHubIssueInputDemo',
	props: Schema.Struct({
		value: Schema.String,
		isFetching: Schema.optional(Schema.Boolean),
		disabled: Schema.optional(Schema.Boolean),
		error: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({ value: Schema.String }),
	message: IssueMessage,
}).make({
	init: ($) => ({ value: $.props.value }),
	update: { UpdatedValue: ($, { value }) => $.evolve({ value }) },
	view: (h, model) =>
		GitHubIssueInput(h, {
			value: model.value,
			onChange: (value) => IssueMessage.UpdatedValue({ value }),
			isFetching: h.props.isFetching,
			disabled: h.props.disabled,
			error: h.props.error,
		}),
})

const Repository = Schema.Struct({
	connectionId: Schema.String,
	repositoryId: Schema.String,
	fullName: Schema.String,
	accountLogin: Schema.String,
	private: Schema.Boolean,
	archived: Schema.Boolean,
})

export const GitHubRepositoryPickerDemo = Html.component({
	name: 'GitHubRepositoryPickerDemo',
	props: Schema.Struct({
		repositories: Schema.Array(Repository),
		selectedRepositoryId: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({ selectedRepositoryId: Schema.NullOr(Schema.String) }),
	message: PickerMessage,
}).make({
	init: ($) => ({ selectedRepositoryId: $.props.selectedRepositoryId }),
	update: { PickedRepository: ($, { repositoryId }) => $.evolve({ selectedRepositoryId: repositoryId }) },
	view: (h, model) =>
		GitHubRepositoryPicker(h, {
			parent: h.div,
			repositories: h.props.repositories,
			selectedRepositoryId: model.selectedRepositoryId,
			onSelect: ({ repositoryId }) => PickerMessage.PickedRepository({ repositoryId }),
		}),
})

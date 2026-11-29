import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

import type { LauncherSuggestionChip } from '../chips/LauncherSuggestionChips'
import { LauncherSuggestionChips } from '../chips/LauncherSuggestionChips.ui'
import { LauncherAutoAdvanceControl } from '../controls/LauncherAutoAdvanceControlWired.ui'
import { LauncherHostStateNotice } from '../controls/LauncherHostStateNotice.ui'
import type { LauncherRecentDraft } from '../drafts/LauncherRecentDrafts'
import { LauncherRecentDrafts } from '../drafts/LauncherRecentDrafts.ui'

const DemoMessage = UiSchema.TaggedEnum({
	ClickedChip: { id: Schema.String },
	ClickedDraft: { id: Schema.String },
	ToggledAutoAdvance: { next: Schema.Boolean },
})

const noMessages = {
	init: () => ({}),
	update: {
		ClickedChip: ($: { readonly model: object }) => $.model,
		ClickedDraft: ($: { readonly model: object }) => $.model,
		ToggledAutoAdvance: ($: { readonly model: object }) => $.model,
	},
}

export const LauncherSuggestionChipsDemo = Html.component({
	name: 'LauncherSuggestionChipsDemo',
	props: Schema.Struct({
		chips: opaque<readonly LauncherSuggestionChip[]>(),
		disabled: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	...noMessages,
	view: (h) =>
		LauncherSuggestionChips(h, {
			chips: h.props.chips,
			disabled: h.props.disabled,
			onSelectChip: (id) => DemoMessage.ClickedChip({ id }),
			onDismissChip: (id) => DemoMessage.ClickedChip({ id }),
		}) ?? h.div.class('contents'),
})

export const LauncherHostStateNoticeDemo = Html.component({
	name: 'LauncherHostStateNoticeDemo',
	props: Schema.Struct({
		state: Schema.Literals(['online', 'starting', 'updating', 'offline', 'removed']),
		message: Schema.String,
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	...noMessages,
	view: (h) => LauncherHostStateNotice(h, { state: h.props.state, message: h.props.message }),
})

export const LauncherRecentDraftsDemo = Html.component({
	name: 'LauncherRecentDraftsDemo',
	props: Schema.Struct({
		drafts: opaque<readonly LauncherRecentDraft[]>(),
		visible: Schema.Boolean,
		disabled: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({}),
	message: DemoMessage,
}).make({
	...noMessages,
	view: (h) =>
		LauncherRecentDrafts(h, {
			drafts: h.props.drafts,
			visible: h.props.visible,
			disabled: h.props.disabled,
			onRestore: (id) => DemoMessage.ClickedDraft({ id }),
			onArchive: (id) => DemoMessage.ClickedDraft({ id }),
			onViewAll: () => DemoMessage.ClickedDraft({ id: 'all' }),
		}) ?? h.div.class('contents'),
})

// The form held the value in React: the demo holds it here, so a click flips it as it did there.
export const LauncherAutoAdvanceDemo = Html.component({
	name: 'LauncherAutoAdvanceDemo',
	props: Schema.Struct({
		workflowType: Schema.Literals(['outline_only', 'prd_tdd', 'freeform', 'oneshot']),
		autoAdvance: Schema.Boolean,
		disabled: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({ autoAdvance: Schema.Boolean }),
	message: DemoMessage,
}).make({
	init: ({ props }) => ({ autoAdvance: props.autoAdvance }),
	update: {
		ClickedChip: ($) => $.model,
		ClickedDraft: ($) => $.model,
		ToggledAutoAdvance: ($, { next }) => $.evolve({ autoAdvance: next }),
	},
	view: (h, model) =>
		LauncherAutoAdvanceControl(h, {
			props: { workflowType: h.props.workflowType, autoAdvance: model.autoAdvance, disabled: h.props.disabled },
			onEmit: {
				Toggled: ({ next }) => DemoMessage.ToggledAutoAdvance({ next }),
				Blurred: () => undefined,
			},
		}),
})

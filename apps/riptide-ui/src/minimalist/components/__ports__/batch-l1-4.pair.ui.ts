import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { UiProvider } from '@/minimalist/lib/ui-state.ui'

import { NewTask, NewTaskProps } from '../NewTask.ui'
import { SharedComposer } from '../SharedComposer.ui'
import { COMPOSER_CATALOG, COMPOSER_SETTINGS } from './batch-l0-6.pair.ui'

// Every port here is drawn the way the React story draws its twin: the same data, the same frame.

export const NewTaskPairDemo = Html.component({
	name: 'NewTaskPairDemo',
	props: NewTaskProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) => UiProvider(h, { props: {}, view: () => NewTask(h, { props: h.props }) }),
})

export const SHARED_KEY = {
	organizationId: 'org',
	sessionId: 's1',
	memberId: 'member',
	contentAccess: 'read-write',
} as const

const noop = () => undefined

export const SharedComposerPairDemo = Html.component({
	name: 'SharedComposerPairDemo',
	props: Schema.Struct({ running: Schema.Boolean }),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: {},
	view: (h) =>
		SharedComposer(h, {
			key: 'shared',
			props: {
				placeholder: 'Ask for follow-up changes',
				settings: COMPOSER_SETTINGS,
				catalog: COMPOSER_CATALOG,
				running: h.props.running,
				canStop: h.props.running,
				options: SHARED_KEY,
				send: () => Promise.resolve(true),
			},
			onEmit: {
				RequestedStop: noop,
				RequestedCompact: noop,
				RequestedSettings: noop,
				RequestedHandoff: noop,
				RequestedClearChip: noop,
				RequestedAddFiles: noop,
				RequestedRetryAttachment: noop,
				RequestedRemoveAttachment: noop,
				RequestedAddIssue: noop,
				RequestedMultiplayer: noop,
				RequestedToast: noop,
			},
			slots: { above: h.div.class('muted').children('Above the input') },
		}),
})

import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { AgentOption } from '@humanlayer/ui/constants/agents'
import {
	getAgentPermissionModeConstraint,
	PERMISSION_MODES,
	resolvePermissionsModeForAgent,
	type PermissionsMode,
} from '@humanlayer/ui/constants/permission-modes'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'

import { hotkeyStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { hotkeysCatalog } from '@/hotkeysCatalog'

import type { LauncherPermissionUnavailableReasons } from './LauncherPermissionControl.ui'
import { LauncherPermissionControl } from './LauncherPermissionControl.ui'

// The form's `permissionsMode` and `agent` values come in as props, and a change goes out as an event.
export const LauncherPermissionControlWiredProps = Schema.Struct({
	permissionsMode: Schema.Literals(PERMISSION_MODES),
	agent: opaque<AgentOption>(),
	disabled: Schema.optional(Schema.Boolean),
	// The id prefix of the mode menu's trigger: two controls on a page need distinct ones.
	idPrefix: Schema.optional(Schema.String),
})

export const LauncherPermissionControlWiredMessage = UiSchema.TaggedEnum({
	PickedPermissionsMode: { mode: Schema.Literals(PERMISSION_MODES) },
	BlurredPermissionControl: {},
	PressedBypassHotkey: {},
})

export const LauncherPermissionControlWiredEvents = UiSchema.TaggedEnum({
	Picked: { mode: Schema.Literals(PERMISSION_MODES) },
	Blurred: {},
})

// A constrained agent (CodeLayer) shows its required mode and refuses every other pick.
const pickOf = (agent: AgentOption, mode: PermissionsMode) => {
	const constraint = getAgentPermissionModeConstraint(agent)
	return constraint && mode !== constraint.requiredMode ? undefined : mode
}

// `LauncherPermissionControlWired(h, { props: { permissionsMode, agent, disabled?, idPrefix? }, onEmit: { Picked: ({ mode }) => msg, Blurred: () => msg } })`.
export const LauncherPermissionControlWired = Html.component({
	name: 'LauncherPermissionControlWired',
	props: LauncherPermissionControlWiredProps,
	model: Schema.Struct({}),
	message: LauncherPermissionControlWiredMessage,
	events: LauncherPermissionControlWiredEvents,
}).make({
	init: () => ({}),
	update: {
		PickedPermissionsMode: ($, { mode }) => {
			const picked = pickOf($.props.agent, mode)
			return picked === undefined
				? $.model
				: $.emit(LauncherPermissionControlWiredEvents.Picked({ mode: picked }))
		},
		BlurredPermissionControl: ($) => $.emit(LauncherPermissionControlWiredEvents.Blurred()),
		PressedBypassHotkey: ($) => {
			const { agent, disabled } = $.props
			if (disabled === true || getAgentPermissionModeConstraint(agent)) {
				return $.model
			}
			const displayedMode = resolvePermissionsModeForAgent(agent, $.props.permissionsMode)
			return $.emit(
				LauncherPermissionControlWiredEvents.Picked({
					mode: displayedMode === 'bypass' ? 'default' : 'bypass',
				}),
			)
		},
	},
	subscriptions: () => [
		Subscription.make(
			'bypass-hotkey',
			hotkeyStream(hotkeysCatalog.sessionDetail.shortcuts.bypass.reactHotkeys, {
				enableOnFormTags: true,
				enableOnContentEditable: true,
				scopes: [HOTKEY_SCOPES.TASK_NEW],
				preventDefault: true,
				stopPropagation: true,
			}).pipe(Stream.map(() => LauncherPermissionControlWiredMessage.PressedBypassHotkey())),
		),
	],
	view: (h) => {
		const { agent, idPrefix } = h.props
		const constraint = getAgentPermissionModeConstraint(agent)
		const displayedMode = resolvePermissionsModeForAgent(agent, h.props.permissionsMode)
		const unavailableReasons: LauncherPermissionUnavailableReasons = Object.fromEntries(
			PERMISSION_MODES.flatMap((mode) =>
				constraint && mode !== constraint.requiredMode ? [[mode, constraint.unavailableReason]] : [],
			),
		)
		return LauncherPermissionControl(h, {
			props: { permissionsMode: displayedMode, unavailableReasons, disabled: h.props.disabled, idPrefix },
			onEmit: {
				Picked: ({ mode }) => LauncherPermissionControlWiredMessage.PickedPermissionsMode({ mode }),
				Blurred: () => LauncherPermissionControlWiredMessage.BlurredPermissionControl(),
			},
		})
	},
})

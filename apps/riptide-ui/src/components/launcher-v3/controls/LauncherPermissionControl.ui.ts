import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { BypassButton } from '@humanlayer/ui/components/action-buttons/bypass-button.ui'
import { PermissionModeButton } from '@humanlayer/ui/components/action-buttons/permission-mode-button.ui'
import { PERMISSION_MODES, type PermissionsMode } from '@humanlayer/ui/constants/permission-modes'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema } from 'effect'

export type LauncherPermissionUnavailableReasons = Partial<Readonly<Record<PermissionsMode, string>>>

export const LauncherPermissionControlProps = Schema.Struct({
	permissionsMode: Schema.Literals(PERMISSION_MODES),
	unavailableReasons: opaque<LauncherPermissionUnavailableReasons>(),
	disabled: Schema.optional(Schema.Boolean),
	// The id of the mode menu's trigger, which the kit needs to find it: two controls on a page need distinct ones.
	idPrefix: Schema.optional(Schema.String),
})

export const LauncherPermissionControlMessage = UiSchema.TaggedEnum({
	ToggledBypass: {},
	PickedPermissionMode: { mode: Schema.Literals(['default', 'accept_edits', 'auto']) },
	BlurredControl: {},
})

export const LauncherPermissionControlEvents = UiSchema.TaggedEnum({
	Picked: { mode: Schema.Literals(PERMISSION_MODES) },
	Blurred: {},
})

// The same icon-only bypass toggle and permission-mode pair as ContinueSessionInput.
// Draw it as `LauncherPermissionControl(h, { props: { permissionsMode, unavailableReasons, disabled?, idPrefix? }, onEmit: { Picked: ({ mode }) => msg, Blurred: () => msg } })`.
export const LauncherPermissionControl = Html.component({
	name: 'LauncherPermissionControl',
	props: LauncherPermissionControlProps,
	model: Schema.Struct({}),
	message: LauncherPermissionControlMessage,
	events: LauncherPermissionControlEvents,
}).make({
	init: () => ({}),
	update: {
		ToggledBypass: ($) =>
			$.emit(
				LauncherPermissionControlEvents.Picked({
					mode: $.props.permissionsMode === 'bypass' ? 'default' : 'bypass',
				}),
			),
		PickedPermissionMode: ($, { mode }) => $.emit(LauncherPermissionControlEvents.Picked({ mode })),
		BlurredControl: ($) => $.emit(LauncherPermissionControlEvents.Blurred()),
	},
	view: (h) => {
		const { permissionsMode, unavailableReasons, idPrefix } = h.props
		const disabled = h.props.disabled ?? false
		// A constrained agent (e.g. CodeLayer requires bypass) marks every other mode unavailable; both buttons lock with that reason.
		const constraintReason =
			unavailableReasons.default ?? unavailableReasons.auto ?? unavailableReasons.accept_edits
		const locked = disabled || constraintReason !== undefined

		// A blur on any descendant reaches the wrapper, as React's onBlur did.
		return h.div
			.class('flex items-center gap-1 text-foreground')
			.on('focusout', LauncherPermissionControlMessage.BlurredControl())
			.children(
				BypassButton(h, {
					props: {
						enabled: permissionsMode === 'bypass',
						disabled: locked,
						disabledTooltip: constraintReason,
					},
					onEmit: { Toggled: () => LauncherPermissionControlMessage.ToggledBypass() },
				}),
				PermissionModeButton(h, {
					props: {
						value: permissionsMode,
						disabled: locked,
						disabledTooltip: constraintReason,
						triggerId: idPrefix === undefined ? undefined : `${idPrefix}-permission-mode-trigger`,
					},
					onEmit: { Picked: ({ mode }) => LauncherPermissionControlMessage.PickedPermissionMode({ mode }) },
				}),
			)
	},
})

import type { PermissionsMode } from '@humanlayer/ui/constants/permission-modes'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useId } from 'react'

import {
	LauncherPermissionControl as LauncherPermissionControlUi,
	LauncherPermissionControlEvents,
} from './LauncherPermissionControl.ui'

export type LauncherPermissionUnavailableReasons = Partial<Readonly<Record<PermissionsMode, string>>>

export interface LauncherPermissionControlProps {
	permissionsMode: PermissionsMode
	unavailableReasons: LauncherPermissionUnavailableReasons
	disabled?: boolean
	onSelectPermissionsMode: (mode: PermissionsMode) => void
	onBlur: () => void
}

/**
 * The same icon-only bypass toggle and permission-mode pair as
 * ContinueSessionInput: a shield that toggles bypass, and a fast-forward menu
 * for the non-bypass modes, both greyed out until a non-default mode is active.
 */
export function LauncherPermissionControl({
	permissionsMode,
	unavailableReasons,
	disabled = false,
	onSelectPermissionsMode,
	onBlur,
}: LauncherPermissionControlProps) {
	// The mode menu's trigger is found by id, so two controls on a page need distinct ones, as Radix's generated ids were.
	const idPrefix = useId()
	return (
		<Island
			component={LauncherPermissionControlUi}
			props={{ permissionsMode, unavailableReasons, disabled, idPrefix }}
			onEmit={(event) =>
				LauncherPermissionControlEvents.match(event, {
					Picked: (e) => onSelectPermissionsMode(e.mode),
					Blurred: () => onBlur(),
				})
			}
		/>
	)
}

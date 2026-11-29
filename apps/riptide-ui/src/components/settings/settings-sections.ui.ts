import { bridgeStream, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import { AuthBridge } from '@/effect-ui/bridge-keys'
import { navigate } from '@/effect-ui/router.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'

import {
	DEFAULT_SETTINGS_SECTION,
	isSettingsSectionVisible,
	SETTINGS_SECTION_PATHS,
	type SettingsSection,
	type SettingsVisibilityContext,
} from './settings-sections'

const sameRoles = (left: SettingsVisibilityContext['roles'], right: SettingsVisibilityContext['roles']) =>
	left === right || (!!left && !!right && left.length === right.length && left.every((role, i) => role === right[i]))

// `useSettingsVisibilityContext()` as a Stream: the roles and the two settings toggles, now and after each change.
//   Subscription.make('visibility', settingsVisibilityStream().pipe(Stream.map(toMessage)))
export const settingsVisibilityStream = (): Stream.Stream<SettingsVisibilityContext> =>
	Stream.zipLatest(
		bridgeStream(AuthBridge).pipe(
			Stream.map(({ roles }) => roles),
			Stream.changesWith(sameRoles),
		),
		Stream.zipLatest(
			zustandStream(useSettingsStore, (state) => state.billingPreviewEnabled),
			zustandStream(useSettingsStore, (state) => state.projectsV2Enabled),
		),
	).pipe(
		Stream.map(([roles, [billingPreviewEnabled, projectsV2Enabled]]) => ({
			roles,
			billingPreviewEnabled,
			projectsV2Enabled,
		})),
	)

// `useSettingsVisibilityContext()` as it is when a Command body runs.
export const readSettingsVisibilityContext = (): SettingsVisibilityContext => {
	const { billingPreviewEnabled, projectsV2Enabled } = useSettingsStore.getState()
	return { roles: readBridge(AuthBridge).roles, billingPreviewEnabled, projectsV2Enabled }
}

// `useRedirectIfSettingsSectionHidden(section)` for a Command body, run once when the route mounts: opening a hidden
// section (deep link or in-app navigation) bounces to General. A live visibility flip does not redirect.
//   Command.make('app/settings/RedirectIfHidden', { args: {} }, () => redirectIfSettingsSectionHidden('billing').pipe(Effect.as(Component.noop)))
export const redirectIfSettingsSectionHidden = (section: SettingsSection): Effect.Effect<void> =>
	Effect.suspend(() =>
		isSettingsSectionVisible(section, readSettingsVisibilityContext())
			? Effect.void
			: navigate({ to: SETTINGS_SECTION_PATHS[DEFAULT_SETTINGS_SECTION], replace: true }),
	)

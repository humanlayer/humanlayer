import type { ClaudeUsageLimits } from '@humanlayer/schemas/zod/host/usage-limits'
import { Island } from '@humanlayer/ui/effect-ui/Island'

import {
	ModelPicker as ModelPickerUi,
	ModelPickerEvents,
	PermissionPicker as PermissionPickerUi,
	PermissionPickerEvents,
} from '@/minimalist/components/ModelPicker.ui'
import type { ComposerSettings, ModelCatalog, ModelOption } from '@/minimalist/lib/models'
import { useUi } from '@/minimalist/lib/ui-state'

/**
 * The model pill and its menu: models grouped by agent, effort, Codex's fast mode, and Claude
 * usage on the host. With `onHandoff`, the session's agent is fixed and the other agent's
 * models start a hand-off instead of switching.
 */
export function ModelPicker({
	settings,
	onSettingsChange,
	catalog,
	usage,
	onHandoff,
	handoffBlocked,
}: {
	settings: ComposerSettings
	onSettingsChange: (settings: ComposerSettings) => void
	catalog: ModelCatalog
	/** The chosen host's Claude usage; the pill shows it once it matters. */
	usage?: { hostName: string; limits: ClaudeUsageLimits | null | undefined }
	onHandoff?: (model: ModelOption) => void
	/** Why the other agent's models can't be picked right now. */
	handoffBlocked?: string | null
}) {
	const { showToast } = useUi()
	return (
		<Island
			component={ModelPickerUi}
			props={{ settings, catalog, usage, handoff: onHandoff !== undefined, handoffBlocked }}
			onEmit={(event) =>
				ModelPickerEvents.match(event, {
					RequestedSettings: (requested) => onSettingsChange(requested.settings),
					RequestedHandoff: ({ model }) => onHandoff?.(model),
					RequestedToast: ({ text }) => showToast(text),
				})
			}
		/>
	)
}

/** How actions get approved. Codex always runs without asking, and Auto needs a model that offers it. */
export function PermissionPicker({
	settings,
	onSettingsChange,
	autoMode,
}: {
	settings: ComposerSettings
	onSettingsChange: (settings: ComposerSettings) => void
	autoMode: boolean
}) {
	return (
		<Island
			component={PermissionPickerUi}
			props={{ settings, autoMode }}
			onEmit={(event) =>
				PermissionPickerEvents.match(event, {
					RequestedSettings: (requested) => onSettingsChange(requested.settings),
				})
			}
		/>
	)
}

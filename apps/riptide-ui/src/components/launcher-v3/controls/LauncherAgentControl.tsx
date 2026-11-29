import type { AgentOption } from '@humanlayer/ui/constants/agents'
import type { ProviderOption } from '@humanlayer/ui/constants/providers'
import { Island } from '@humanlayer/ui/effect-ui/Island'
import { useId } from 'react'

import { LauncherAgentControl as LauncherAgentControlUi, LauncherAgentControlEvents } from './LauncherAgentControl.ui'

export interface LauncherAgentModelOption {
	value: string
	label: string
	effortLevels: readonly string[]
	defaultEffort: string | null
}

export interface LauncherAgentProviderOption {
	agent: AgentOption
	agentLabel: string
	provider: ProviderOption
	models: readonly LauncherAgentModelOption[]
}

export interface LauncherAgentSelection {
	agent: AgentOption
	provider: ProviderOption
	model: string
	effort: string | null
}

export interface LauncherAgentControlProps extends LauncherAgentSelection {
	options: readonly LauncherAgentProviderOption[]
	fastMode: boolean
	fastModeSupported: boolean
	disabled?: boolean
	onSelectAgentSettings: (selection: LauncherAgentSelection) => void
	onFastModeChange: (enabled: boolean) => void
	onBlur: () => void
}

export function LauncherAgentControl({
	agent,
	provider,
	model,
	effort,
	options,
	fastMode,
	fastModeSupported,
	disabled = false,
	onSelectAgentSettings,
	onFastModeChange,
	onBlur,
}: LauncherAgentControlProps) {
	// The triggers and their menus find each other by id, so two controls on a page need distinct ones, as Radix's generated ids were.
	const idPrefix = useId()
	return (
		<Island
			component={LauncherAgentControlUi}
			props={{ agent, provider, model, effort, options, fastMode, fastModeSupported, disabled, idPrefix }}
			onEmit={(event) =>
				LauncherAgentControlEvents.match(event, {
					SelectedAgentSettings: (e) =>
						onSelectAgentSettings({
							agent: e.agent,
							provider: e.provider,
							model: e.model,
							effort: e.effort,
						}),
					ChangedFastMode: (e) => onFastModeChange(e.enabled),
					Blurred: () => onBlur(),
				})
			}
		/>
	)
}

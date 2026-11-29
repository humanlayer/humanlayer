import { Island } from '@humanlayer/ui/effect-ui/Island'

import { LauncherSuggestionChipsWired as LauncherSuggestionChipsWiredUi } from './LauncherSuggestionChipsWired.ui'

export interface LauncherSuggestionChipsWiredProps {
	disabled?: boolean
}

export function LauncherSuggestionChipsWired({ disabled }: LauncherSuggestionChipsWiredProps) {
	return <Island component={LauncherSuggestionChipsWiredUi} props={{ disabled }} />
}

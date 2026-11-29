import { Island } from '@humanlayer/ui/effect-ui/Island'

import { CommandPaletteHarness as CommandPaletteHarnessUi } from './command-palette-harness.ui'

type PayloadMode = 'composite-value' | 'split-keywords'
type ChurnMode = 'none' | 'matched-sessions' | 'dataset-wide'

export interface CommandPaletteHarnessProps {
	taskCount?: number
	sessionCount?: number
	largePromptChars?: number
	matchingSessionCount?: number
	payloadMode?: PayloadMode
	churnMode?: ChurnMode
	churnIntervalMs?: number
	churnOnMount?: boolean
	simulateDebounceMs?: number
	queryText?: string
	autoTypeCadenceMs?: number
	autoTypeOnMount?: boolean
	showPromptPreview?: boolean
}

export function CommandPaletteHarness(props: CommandPaletteHarnessProps) {
	// The React version reset its state when the data it was built from changed: a new key starts the island over.
	const islandKey = JSON.stringify([
		props.taskCount,
		props.sessionCount,
		props.largePromptChars,
		props.matchingSessionCount,
		props.queryText,
		props.churnMode,
		props.churnOnMount,
	])
	return <Island component={CommandPaletteHarnessUi} props={props} islandKey={islandKey} />
}

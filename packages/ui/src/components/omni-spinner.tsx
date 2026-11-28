import { Island } from '../effect-ui/Island'
import { OmniSpinner as OmniSpinnerUi } from './omni-spinner.ui'

const DEFAULT_VERBS = [
	'accelerating',
	'actuating',
	'adhering',
	'aggregating',
	'amplifying',
	'anthropomorphizing',
	'attending',
	'balancing',
	'bamboozling',
	'capacitizing',
	'clauding',
	'collapsing',
	'conducting',
	'defragmenting',
	'densifying',
	'diffusing',
	'enchanting',
	'enshrining',
	'extrapolating',
	'finagling',
	'fixating',
	'frolicking',
	'fusing',
	'generating',
	'gravitating',
	'harmonizing',
	'hyperthreading',
	'hypothecating',
	'ideating',
	'inducting',
	'ionizing',
	'layering',
	'mechanizing',
	'overclocking',
	'overcomplicating',
	'philosophizing',
	'photosynthesizing',
	'potentiating',
	'proliferating',
	'propagating',
	'prototyping',
	'quantizing',
	'radiating',
	'recalibrating',
	'receiving',
	'reflecting',
	'riffing',
	'schlepping',
	'shapeshifting',
	'simplifying',
	'sublimating',
	'superconducting',
	'synergizing',
	'thriving',
	'transcribing',
	'transisting',
	'triangulating',
	'vibing',
	'zooming',
]

/** Single-verb list for callers who want a plain "Thinking" instead of the rotating verbs. */
const PLAIN_VERBS = ['thinking']

export interface OmniSpinnerProps {
	/** Additional CSS classes */
	className?: string
	/** Whether to show the verb text. Defaults to true */
	showVerb?: boolean
	/** Custom verb list. Defaults to built-in list */
	verbs?: string[]
	/** Fixed status text shown in place of the rotating verbs while set */
	label?: string
}

export function OmniSpinner({ className, showVerb = true, verbs = DEFAULT_VERBS, label }: OmniSpinnerProps) {
	return <Island component={OmniSpinnerUi} props={{ className, showVerb, verbs, label }} />
}

export { DEFAULT_VERBS, PLAIN_VERBS }

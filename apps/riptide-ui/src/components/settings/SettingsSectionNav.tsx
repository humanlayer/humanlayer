import { Island } from '@humanlayer/ui/effect-ui/Island'

import { SettingsSectionNav as SettingsSectionNavUi } from './SettingsSectionNav.ui'

/**
 * The settings section-nav sidebar that replaces the task tree while settings
 * routes are active. Renders the grouped section list with the active section
 * highlighted, hides conditional sections (and empty group headers), shows a
 * jump-number for the first ten items (0–9), and offers a "Back to app"
 * affordance. The column sizes to its own content rather than being
 * resizable/collapsible.
 */
export function SettingsSectionNav() {
	return <Island component={SettingsSectionNavUi} props={{}} />
}

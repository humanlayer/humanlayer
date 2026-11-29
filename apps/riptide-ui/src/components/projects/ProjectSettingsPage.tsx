import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ProjectSettingsPage as ProjectSettingsPageUi } from './ProjectSettingsPage.ui'

/** The page is ProjectSettingsPage.ui.ts; this hosts it in the React tree. */
export function ProjectSettingsPage() {
	return <Island component={ProjectSettingsPageUi} props={{}} />
}

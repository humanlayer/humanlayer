import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ProjectCreatePage as ProjectCreatePageUi } from './ProjectCreatePage.ui'

export function ProjectCreatePage({ onboarding = false }: { readonly onboarding?: boolean }) {
	return <Island component={ProjectCreatePageUi} props={{ onboarding }} islandKey="project-create-page" />
}

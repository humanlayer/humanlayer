import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ProjectCreatePage, ProjectCreatePageProps } from '@/components/projects/ProjectCreatePage.ui'

export const ProjectCreateRouteProps = ProjectCreatePageProps

export const ProjectCreateRoute = Html.component({
	name: 'ProjectCreateRoute',
	props: ProjectCreateRouteProps,
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => ProjectCreatePage(h, { props: { onboarding: h.props.onboarding } }),
})

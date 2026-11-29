import { Island } from '@humanlayer/ui/effect-ui/Island'

import { ResourceNotFound as ResourceNotFoundUi } from './ResourceNotFound.ui'

interface ResourceNotFoundProps {
	title?: string
	description?: string
	showOrganizationSwitcher?: boolean
	backTo?: {
		label: string
		path: string
	}
}

export function ResourceNotFound({ title, description, showOrganizationSwitcher, backTo }: ResourceNotFoundProps) {
	return <Island component={ResourceNotFoundUi} props={{ title, description, showOrganizationSwitcher, backTo }} />
}

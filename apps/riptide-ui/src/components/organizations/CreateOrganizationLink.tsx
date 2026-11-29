import { Island } from '@humanlayer/ui/effect-ui/Island'

import { CreateOrganizationLink as CreateOrganizationLinkUi } from './CreateOrganizationLink.ui'

interface CreateOrganizationLinkProps {
	compact?: boolean
	className?: string
	disabled?: boolean
}

export function CreateOrganizationLink({ compact, className, disabled }: CreateOrganizationLinkProps) {
	return <Island component={CreateOrganizationLinkUi} props={{ compact, className, disabled }} />
}

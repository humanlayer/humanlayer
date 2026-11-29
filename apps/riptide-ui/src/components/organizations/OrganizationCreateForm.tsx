import { Island } from '@humanlayer/ui/effect-ui/Island'

import { OrganizationCreateForm as OrganizationCreateFormUi } from './OrganizationCreateForm.ui'

/** The form is OrganizationCreateForm.ui.ts; this hosts it in the React tree. */
export function OrganizationCreateForm() {
	return <Island component={OrganizationCreateFormUi} props={{}} />
}

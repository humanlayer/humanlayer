import { Island } from '@humanlayer/ui/effect-ui/Island'

import { OrganizationListItem as OrganizationListItemUi, OrganizationListItemEvents } from './OrganizationListItem.ui'

interface OrganizationListItemProps {
	organization: {
		organizationId: string
		organizationName: string
		role?: string
	}
	domains?: string[]
	onSelect: (organizationId: string) => void
	isLoading?: boolean
	disabled?: boolean
}

export function OrganizationListItem({
	organization,
	domains,
	onSelect,
	isLoading,
	disabled,
}: OrganizationListItemProps) {
	return (
		<Island
			component={OrganizationListItemUi}
			islandKey={organization.organizationId}
			props={{ organization, domains, isLoading, disabled }}
			onEmit={(event) =>
				OrganizationListItemEvents.match(event, {
					RequestedSelect: ({ organizationId }) => onSelect(organizationId),
				})
			}
		/>
	)
}

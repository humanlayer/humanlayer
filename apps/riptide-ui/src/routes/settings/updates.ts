import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/settings/updates')({
	// `?updateCheck=true` (from the "Check for updates" command) checks once on arrival.
	validateSearch: (search: Record<string, unknown>): { updateCheck?: true } =>
		search.updateCheck === true || search.updateCheck === 'true' ? { updateCheck: true } : {},
})

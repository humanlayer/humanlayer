import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_app/auth/signin')({
	validateSearch: (
		search,
	): {
		context?: string
		organizationId?: string
	} => ({
		context: typeof search.context === 'string' ? search.context : undefined,
		organizationId: typeof search.organizationId === 'string' ? search.organizationId : undefined,
	}),
})

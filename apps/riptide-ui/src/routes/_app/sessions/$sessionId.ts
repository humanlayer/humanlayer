import { createFileRoute } from '@tanstack/react-router'

import { sessionDetailSearchSchema } from './$sessionId.page'

export const Route = createFileRoute('/_app/sessions/$sessionId')({
	validateSearch: sessionDetailSearchSchema,
	loader: ({ params, context, location }) => {
		// Skip preloading for archived sessions (from archive pages)
		const searchParams = new URLSearchParams(location.search)
		const isFromArchive = searchParams.get('from')?.startsWith('archive-')
		context.preloadService?.preloadSessionDetail(params.sessionId, isFromArchive)
	},
})

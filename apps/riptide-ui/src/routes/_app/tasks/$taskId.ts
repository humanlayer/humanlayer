import { createFileRoute } from '@tanstack/react-router'

import { taskDetailSearchSchema } from './$taskId.page'

export const Route = createFileRoute('/_app/tasks/$taskId')({
	validateSearch: taskDetailSearchSchema,
	loader: ({ params, context, location }) => {
		// Skip preloading for archived tasks (from archive pages)
		const searchParams = new URLSearchParams(location.search)
		const isFromArchive = searchParams.get('from') === 'archive-tasks'
		context.preloadService?.preloadTaskDetail(params.taskId, isFromArchive)
	},
})

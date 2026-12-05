import { createFileRoute } from '@tanstack/react-router'

import { settingsSearchSchema } from '@/lib/settings-search'

export const Route = createFileRoute('/settings')({
	validateSearch: settingsSearchSchema,
})

import { createFileRoute } from '@tanstack/react-router'

import { sessionsSearchSchema } from '@/components/sessions-page/sessionsRoute'

export const Route = createFileRoute('/_app/sessions/')({
	validateSearch: sessionsSearchSchema,
})

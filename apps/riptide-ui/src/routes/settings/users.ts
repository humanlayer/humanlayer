import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

const UsersSettingsSearchSchema = z.object({ userId: z.string().optional() })

export const Route = createFileRoute('/settings/users')({
	validateSearch: UsersSettingsSearchSchema,
})

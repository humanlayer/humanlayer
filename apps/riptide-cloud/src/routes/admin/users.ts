import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

const AdminUsersSearchSchema = z.object({
	userId: z.string().optional(),
})

export const Route = createFileRoute('/admin/users')({
	// `?userId=` is the source of truth for which member's detail panel is open,
	// so the panel is deep-linkable (e.g. from the Team Metrics "Top Users" table).
	validateSearch: AdminUsersSearchSchema,
})

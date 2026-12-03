import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

const invitationsSearchSchema = z.object({
	invite: z.string().optional(),
})

export const Route = createFileRoute('/admin/invitations')({
	validateSearch: invitationsSearchSchema,
})

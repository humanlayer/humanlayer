import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

const sharedArtifactSearchSchema = z.object({ key: z.string().optional() })

export const Route = createFileRoute('/shared/artifacts/$artifactId')({
	validateSearch: sharedArtifactSearchSchema,
})

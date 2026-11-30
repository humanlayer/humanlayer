import { Island } from '@humanlayer/ui/effect-ui/Island'
import { createFileRoute } from '@tanstack/react-router'
import z from 'zod/v4'

import { optionalBooleanSearchParam } from '@/lib/search-params'

import { SharedArtifactPage as SharedArtifactPageUi } from './$artifactId.ui'

const sharedArtifactSearchSchema = z.object({
	key: z.string().optional(),
	// Comment and heading links the shared viewer copies (see ArtifactViewerV2).
	artifactId: z.string().optional(),
	comment: z.string().optional(),
	headingId: z.string().optional(),
	fullscreen: optionalBooleanSearchParam,
})

export const Route = createFileRoute('/shared/artifacts/$artifactId')({
	validateSearch: sharedArtifactSearchSchema,
	component: SharedArtifactPage,
})

function SharedArtifactPage() {
	return <Island component={SharedArtifactPageUi} props={{}} />
}

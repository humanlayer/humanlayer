import { HtmlServer } from '@effect/ui/html'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { ArtifactVersionSelectorsRoot } from './ArtifactVersionSelectors.ui'
import type { ArtifactVersionsState } from './useArtifactVersions.ui'

const NOW = Date.UTC(2026, 0, 15, 12, 0, 0)

const state = (overrides: Partial<ArtifactVersionsState> = {}): ArtifactVersionsState => ({
	options: [
		{
			id: 'latest',
			label: 'Version 3',
			createdAt: NOW,
			createdBy: 'Current artifact',
			addedLines: 18,
			removedLines: 3,
		},
		{ id: 'v2', label: 'Version 2', createdAt: NOW - 86_400_000, createdBy: 'Ada', addedLines: 6, removedLines: 1 },
	],
	sourceId: 'v2',
	destinationId: 'latest',
	sourceLabel: 'Version 2',
	destinationLabel: 'Version 3',
	sourceText: 'one\ntwo\n',
	destinationText: 'one\n2\n',
	isLoading: false,
	error: null,
	...overrides,
})

const render = (model: ArtifactVersionsState, showLineCounts = false) =>
	Effect.runPromise(
		HtmlServer.renderToHtml(ArtifactVersionSelectorsRoot, { model, showLineCounts }).pipe(
			Effect.map(({ html }) => html),
		),
	)

it('draws both pickers with the compact labels and the arrow between them', async () => {
	const html = await render(state())
	expect(html).toContain('aria-label="Artifact versions"')
	expect(html).toContain('aria-label="Source version"')
	expect(html).toContain('aria-label="Destination version"')
	expect(html).toContain('>V2<')
	expect(html).toContain('>V3<')
	expect(html).toContain('lucide-arrow-left')
	expect(html).not.toContain('additions')
})

it('draws the line counts of the compared versions', async () => {
	const html = await render(state(), true)
	expect(html).toContain('aria-label="1 additions, 1 deletions"')
})

it('draws nothing while there are no versions', async () => {
	const html = await render(state({ options: [] }))
	expect(html).not.toContain('Artifact versions')
})

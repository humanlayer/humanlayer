import { expect, it } from 'vitest'

import { noVersionSelections, selectVersionDestination, selectVersionSource } from './useArtifactVersions.ui'

it('keeps the destination when the source changes, per artifact', () => {
	const next = selectVersionSource(noVersionSelections, 'a1', 'latest', 'v2')
	expect(next.get('a1')).toEqual({ sourceId: 'v2', destinationId: 'latest' })
	expect(next.get('a2')).toBeUndefined()
	expect(noVersionSelections.size).toBe(0)
})

it('keeps the source when the destination changes, and ignores a destination with no source', () => {
	const next = selectVersionDestination(noVersionSelections, 'a1', 'v1', 'v3')
	expect(next.get('a1')).toEqual({ sourceId: 'v1', destinationId: 'v3' })
	expect(selectVersionDestination(noVersionSelections, 'a1', null, 'v3')).toBe(noVersionSelections)
})

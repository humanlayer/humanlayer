import { designDiscussionMarkdown } from '@humanlayer/ui/components/artifact-viewer/mock-data'

import type { MobileArtifactItem } from '../MobileArtifactSheet'

export type MobileArtifactSheetCaseName = 'list' | 'markdown' | 'empty' | 'json'

export interface MobileArtifactSheetCase {
	artifacts: MobileArtifactItem[]
	selectedArtifactId: string | null
	selectedArtifactContent?: string
}

const SAMPLE_ARTIFACTS: MobileArtifactItem[] = [
	{ artifactId: 'art-1', filename: '.humanlayer/tasks/demo/03-design-discussion.md', category: 'edited' },
	{ artifactId: 'art-2', filename: '.humanlayer/tasks/demo/04-structure-outline.md', category: 'new' },
	{ artifactId: 'art-3', filename: '.humanlayer/tasks/demo/source.md', category: 'source', hasUnreadComments: true },
	{ artifactId: 'art-4', filename: '.humanlayer/tasks/demo/hooks/useTheme.ts', category: 'new' },
	{ artifactId: 'art-5', filename: '.humanlayer/tasks/demo/upload.zip', category: 'unreferenced' },
]

export const mobileArtifactSheetCase = (name: MobileArtifactSheetCaseName): MobileArtifactSheetCase => {
	switch (name) {
		case 'list':
			return { artifacts: SAMPLE_ARTIFACTS, selectedArtifactId: null }
		case 'markdown':
			return {
				artifacts: SAMPLE_ARTIFACTS,
				selectedArtifactId: 'art-1',
				selectedArtifactContent: designDiscussionMarkdown,
			}
		case 'empty':
			return { artifacts: [], selectedArtifactId: null }
		case 'json':
			return {
				artifacts: [{ artifactId: 'json-1', filename: 'task-state.json', category: 'new' }],
				selectedArtifactId: 'json-1',
				selectedArtifactContent: '{"task":"viewer","ready":true,"items":[1,2,3]}',
			}
	}
}

import { describe, expect, test } from 'vitest'

import { remarkTaskArtifactImages, TASK_ARTIFACT_IMAGE_TAG } from './task-artifact-remark'

function imageTag(url: string): unknown {
	const image = { type: 'image', url, alt: 'shot' } as { type: string; url: string; data?: { hName?: string } }
	remarkTaskArtifactImages()({ type: 'root', children: [{ type: 'paragraph', children: [image] }] })
	return image.data?.hName
}

describe('remarkTaskArtifactImages', () => {
	test('shows a path into a task folder from its artifact', () => {
		expect(imageTag('.humanlayer/tasks/eng-1/shot.png')).toBe(TASK_ARTIFACT_IMAGE_TAG)
	})

	test('loads a web address to a task folder as written', () => {
		expect(imageTag('https://github.com/acme/app/raw/main/.humanlayer/tasks/eng-1/shot.png')).toBeUndefined()
	})
})

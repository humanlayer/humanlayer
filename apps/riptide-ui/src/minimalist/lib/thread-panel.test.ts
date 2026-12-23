import { describe, expect, it, vi } from 'vitest'

import { linkRequest, scrollOnce } from '@/minimalist/lib/thread-panel'

describe('linkRequest', () => {
	it('opens the linked document and comment, or Review on a linked diff comment', () => {
		const artifacts = [{ id: 'a1' }]
		expect(linkRequest({ artifactId: 'a1' }, artifacts, true)).toEqual({ tab: 'artifact:a1' })
		expect(linkRequest({ artifactId: 'a1', commentId: 'c1' }, artifacts, true)).toEqual({
			tab: 'artifact:a1',
			comment: 'c1',
		})
		expect(linkRequest({ diffFileId: 'f1', diffCommentId: 'c1' }, artifacts, true)).toEqual({
			tab: 'review',
			file: 'f1',
			comment: 'c1',
		})
	})

	it("reads the standard UI's copied links, which name the comment `comment`", () => {
		expect(linkRequest({ artifactId: 'a1', comment: 'c1' }, [{ id: 'a1' }], true)).toEqual({
			tab: 'artifact:a1',
			comment: 'c1',
		})
	})

	it('ignores documents the task lacks and diff links in tasks without a diff', () => {
		expect(linkRequest({ artifactId: 'gone' }, [], true)).toBeNull()
		expect(linkRequest({ diffCommentId: 'c1' }, [], false)).toBeNull()
	})
})

describe('scrollOnce', () => {
	it('scrolls once per request, however often the element mounts', () => {
		const element = { scrollIntoView: vi.fn() } as unknown as HTMLElement
		const first = {}
		scrollOnce(first, 'center')(element)
		scrollOnce(first, 'center')(element)
		expect(element.scrollIntoView).toHaveBeenCalledTimes(1)
		scrollOnce({}, 'center')(element)
		scrollOnce(null, 'center')(element)
		expect(element.scrollIntoView).toHaveBeenCalledTimes(2)
	})
})

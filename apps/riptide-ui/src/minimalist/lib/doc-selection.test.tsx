import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { TaskArtifactReference } from '@/lib/task-artifact-path'
import { Prose } from '@/minimalist/components/Prose'
import { splitBlocks } from '@/minimalist/lib/artifacts'
import { anchorSpan, docBlocks, rangeAnchor } from '@/minimalist/lib/doc-anchors'
import { domRange, readSelection, renderedBlocks } from '@/minimalist/lib/doc-selection'

vi.mock('@/hooks/useTaskArtifactUrl', () => ({
	useTaskArtifactUrl: ({ fileName }: TaskArtifactReference) => ({
		artifact: { id: fileName, task_id: 'task-1', last_updated_at: null },
		url: `https://s3.test/${fileName}`,
		error: null,
		isLoading: false,
	}),
}))
vi.mock('@/components/providers/SyncProvider', () => ({ useSync: () => ({}) }))
vi.mock('@tanstack/react-router', async (original) => ({
	...(await original<typeof import('@tanstack/react-router')>()),
	useNavigate: () => vi.fn(),
}))
vi.mock('@/minimalist/lib/thread-panel', () => ({ useOpenInTask: () => vi.fn(), relink: () => ({}) }))

const SIX_LOGOS = [1, 2, 3, 4, 5, 6].map((n) => `![logo ${n}](.humanlayer/tasks/t/logo-${n}.png)`).join('\n')

const DOCUMENTS: Array<[name: string, markdown: string, phrases: string[]]> = [
	[
		'text and a host image',
		'Intro paragraph here.\n\nSee the mockup ![m](/tmp/m.png) before you start.\n\nOutro text here.',
		['See the mockup', 'before you start', 'Outro text'],
	],
	[
		'text and a task image',
		'Intro paragraph here.\n\nSee the mockup ![m](.humanlayer/tasks/t/m.png) before you start.',
		['See the mockup', 'before you start'],
	],
	['text and a web image', 'See the badge ![b](https://x.test/b.png) for status.', ['See the badge', 'for status']],
	['a host image in a quote', '> Before text\n>\n> ![a](/tmp/a.png)\n>\n> After text', ['Before text', 'After text']],
	[
		'a task image in a quote',
		'> Before text\n>\n> ![a](.humanlayer/tasks/t/a.png)\n>\n> After text',
		['Before text', 'After text'],
	],
	[
		'an image in a list item',
		'- open ![a](/tmp/a.png) then click save\n- second item',
		['open', 'click save', 'second item'],
	],
	[
		'an image in a table cell',
		'| a | b |\n|---|---|\n| ![x](/tmp/x.png) see here | other cell |',
		['see here', 'other cell'],
	],
	['six images in a paragraph', `Six concepts:\n${SIX_LOGOS}\nPick one.`, ['Six concepts', 'Pick one']],
	['an image alone, then text', '![a](/tmp/a.png)\n\n## Next\n\nText after it.', ['Next', 'Text after']],
	['a linked image alone, then text', '[![s](/tmp/s.png)](https://x.test)\n\nText after it.', ['Text after']],
	[
		'images alone in a quote, then text',
		'> ![a](/tmp/a.png)\n> ![b](.humanlayer/tasks/t/b.png)\n>\n> After text',
		['After text'],
	],
	['an image with a caption', '![d](/tmp/d.png)\n*Figure one*', ['Figure one']],
]

const PHRASES = DOCUMENTS.flatMap(([name, markdown, phrases]) =>
	phrases.map((phrase) => [name, phrase, markdown] as const),
)

/** The document as the artifact panel renders it: each top-level block in its own `data-block`. */
function renderDocument(markdown: string) {
	const blocks = splitBlocks(markdown)
	const { container } = render(
		<>
			{blocks.map((block, index) => (
				<div key={index} data-block={index}>
					<Prose text={block} />
				</div>
			))}
		</>,
	)
	return { container, anchors: docBlocks(blocks) }
}

/** The text node that holds `phrase`, in the document's text or in an image card. */
function textHolding(container: HTMLElement, phrase: string, inCard = false): Text {
	const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const card = Boolean(node.parentElement?.closest('.embed'))
		if (node.textContent?.includes(phrase) && card === inCard) return node as Text
	}
	throw new Error(`No text holds ${phrase}`)
}

type Point = { node: Text; offset: number }

function startOf(container: HTMLElement, phrase: string, inCard = false): Point {
	const node = textHolding(container, phrase, inCard)
	return { node, offset: node.data.indexOf(phrase) }
}

function endOf(container: HTMLElement, phrase: string, inCard = false): Point {
	const start = startOf(container, phrase, inCard)
	return { node: start.node, offset: start.offset + phrase.length }
}

/** Selects from one point to another, as a reader's drag would. */
function select(from: Point, to: Point) {
	const range = document.createRange()
	range.setStart(from.node, from.offset)
	range.setEnd(to.node, to.offset)
	const selection = window.getSelection()
	selection?.removeAllRanges()
	selection?.addRange(range)
	return readSelection(selection)
}

describe('document comments around images', () => {
	it.each(DOCUMENTS)('%s: renders the blocks that comments anchor to', (_, markdown) => {
		const { container, anchors } = renderDocument(markdown)

		const tops = [...container.querySelectorAll('[data-block]')]
		expect(tops.map((top) => renderedBlocks(top).length)).toEqual(
			tops.map((_, top) => anchors.filter((block) => block.top === top).length),
		)
	})

	it.each(PHRASES)('%s: selecting %j starts a comment on it', (_, phrase, markdown) => {
		const { container, anchors } = renderDocument(markdown)
		const selected = select(startOf(container, phrase), endOf(container, phrase))

		expect(selected && rangeAnchor(anchors, selected.start, selected.end)?.selectedText).toBe(phrase)
	})

	it.each(PHRASES)('%s: a comment on %j highlights it', (_, phrase, markdown) => {
		const { container, anchors } = renderDocument(markdown)
		const block = anchors.find((candidate) => candidate.kind === 'textblock' && candidate.text.includes(phrase))
		if (!block) throw new Error(`No block holds ${phrase}`)
		const offset = block.text.indexOf(phrase)
		const anchor = rangeAnchor(
			anchors,
			{ top: block.top, ordinal: block.ordinal, offset },
			{ top: block.top, ordinal: block.ordinal, offset: offset + phrase.length },
		)
		const span = anchor && anchorSpan(anchors, anchor)

		expect(span && domRange(container, span.start, span.end)?.toString()).toBe(phrase)
	})
})

const ALONE_ON_A_LINE = [
	['a linked image', '[![s](/tmp/s.png)](https://x.test)'],
	['an emphasized image', '*![s](/tmp/s.png)*'],
]

describe('selections inside an image card', () => {
	it.each(['sheet.png', 'Six logo concepts', 'on the host'])('selecting %j in a card starts no comment', (phrase) => {
		const { container } = renderDocument('Intro.\n\n![Six logo concepts](/tmp/sheet.png)\n\nAfter.')

		expect(select(startOf(container, phrase, true), endOf(container, phrase, true))).toBeNull()
	})

	it('starts no comment from the note of a card inside a paragraph', () => {
		const { container } = renderDocument('See the mockup ![m](/tmp/m.png) before you start.')

		expect(select(startOf(container, 'on the host', true), endOf(container, 'on the host', true))).toBeNull()
	})

	it('keeps the text of a drag that ends in a card', () => {
		const { container, anchors } = renderDocument('See the mockup ![m](/tmp/m.png) before you start.')
		const selected = select(startOf(container, 'the mockup'), endOf(container, 'on the host', true))

		expect(selected && rangeAnchor(anchors, selected.start, selected.end)?.selectedText).toBe('the mockup ')
	})

	it.each(ALONE_ON_A_LINE)('starts no comment from a drag from the line above into %s', (_, image) => {
		const { container } = renderDocument(`Intro.\n\n${image}\n\nAfter.`)

		expect(select(endOf(container, 'Intro.'), endOf(container, 'on the host', true))).toBeNull()
	})

	it.each(ALONE_ON_A_LINE)('starts no comment from a drag from %s to the next line', (_, image) => {
		const { container } = renderDocument(`Intro.\n\n${image}\n\nAfter.`)

		expect(select(startOf(container, 's.png', true), startOf(container, 'After.'))).toBeNull()
	})
})

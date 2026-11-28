import type { Meta, StoryObj } from '@storybook/react'
import { useCallback, useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'

import '../../artifact-viewer-v2/artifact-viewer-v2.css'
import { CommentOriginalText } from '../../artifact-viewer-v2/comments/CommentOriginalText'
import { cn } from '../../lib/utils'

const PREVIEW_LINES = 3


interface CommentOriginalTextProps {
	/** Saved selection text, rendered as plain text with its line breaks. */
	text: string
}

/**
 * The saved quote an Outdated comment was left on. The preview is clamped by
 * CSS only, so the full text stays in the DOM; a toggle appears while the
 * quote runs past the preview.
 */
function LegacyCommentOriginalText({ text }: CommentOriginalTextProps) {
	const [expanded, setExpanded] = useState(false)
	const [overflowing, setOverflowing] = useState(false)
	// Re-measure on resize: the rail can mount narrow and widen afterwards.
	const measure = useCallback(
		(node: HTMLQuoteElement | null) => {
			if (!node || expanded) return
			const check = () => setOverflowing(node.scrollHeight > node.clientHeight + 1)
			check()
			if (typeof ResizeObserver === 'undefined') return
			const observer = new ResizeObserver(check)
			observer.observe(node)
			return () => observer.disconnect()
		},
		[expanded],
	)
	const canExpand = expanded || overflowing || text.split('\n').length > PREVIEW_LINES

	return (
		<div className="artifact-viewer-v2-comment-original-text">
			<span className="artifact-viewer-v2-comment-original-text-label">Original text</span>
			<blockquote
				ref={measure}
				className={cn(
					'artifact-viewer-v2-comment-original-text-quote',
					expanded && 'artifact-viewer-v2-comment-original-text-quote-expanded',
				)}
			>
				{text}
			</blockquote>
			{canExpand ? (
				<button
					type="button"
					className="artifact-viewer-v2-comment-thread-action"
					aria-expanded={expanded}
					onClick={() => setExpanded((open) => !open)}
				>
					{expanded ? 'Show less' : 'Show more'}
				</button>
			) : null}
		</div>
	)
}

const meta = { title: 'Ports/CommentOriginalText', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const SHORT = 'The quoted paragraph was rewritten after this comment.'
const MULTILINE = 'Line one of the quote\nLine two of the quote\nLine three of the quote\nLine four of the quote\nLine five of the quote'
const WRAPPING =
	'A very long single line of saved selection text that wraps across many rows inside a narrow rail so the three line clamp has to cut it off before the end of the quote and the toggle must appear for it.'

const frame = { width: '14rem' } as const

const showMore = async (canvasElement: HTMLElement) => {
	const canvas = within(canvasElement)
	await userEvent.click(await canvas.findByRole('button', { name: 'Show more' }))
	await expect(await canvas.findByRole('button', { name: 'Show less' })).toBeTruthy()
}

export const ReactShort: Story = {
	render: () => (
		<div style={frame}>
			<LegacyCommentOriginalText text={SHORT} />
		</div>
	),
}
export const PortShort: Story = {
	render: () => (
		<div style={frame}>
			<CommentOriginalText text={SHORT} />
		</div>
	),
}

export const ReactMultiline: Story = {
	render: () => (
		<div style={frame}>
			<LegacyCommentOriginalText text={MULTILINE} />
		</div>
	),
}
export const PortMultiline: Story = {
	render: () => (
		<div style={frame}>
			<CommentOriginalText text={MULTILINE} />
		</div>
	),
}

export const ReactWrapping: Story = {
	render: () => (
		<div style={frame}>
			<LegacyCommentOriginalText text={WRAPPING} />
		</div>
	),
}
export const PortWrapping: Story = {
	render: () => (
		<div style={frame}>
			<CommentOriginalText text={WRAPPING} />
		</div>
	),
}

export const ReactWrappingExpanded: Story = {
	render: () => (
		<div style={frame}>
			<LegacyCommentOriginalText text={WRAPPING} />
		</div>
	),
	play: ({ canvasElement }) => showMore(canvasElement),
}
export const PortWrappingExpanded: Story = {
	render: () => (
		<div style={frame}>
			<CommentOriginalText text={WRAPPING} />
		</div>
	),
	play: ({ canvasElement }) => showMore(canvasElement),
}

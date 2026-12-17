import { Image } from '@tiptap/extension-image'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import type { ComponentType } from 'react'

export interface ArtifactImageProps {
	/** The path or address as the document wrote it. */
	src: string
	alt: string
	title?: string
}

/**
 * Draws an image of a document. A document's images are often paths to other files of its task, which
 * only the app knows how to load, so the app can draw them.
 */
export type ArtifactImageRenderer = ComponentType<ArtifactImageProps>

/** TipTap's image extension, drawn by `render` when there is one. */
export function artifactImageExtension(render: ArtifactImageRenderer | undefined) {
	if (!render) return Image
	const Render = render
	const View = ({ node }: ReactNodeViewProps<HTMLElement>) => (
		<NodeViewWrapper className="artifact-image">
			<Render
				src={typeof node.attrs.src === 'string' ? node.attrs.src : ''}
				alt={typeof node.attrs.alt === 'string' ? node.attrs.alt : ''}
				title={typeof node.attrs.title === 'string' ? node.attrs.title : undefined}
			/>
		</NodeViewWrapper>
	)
	return Image.extend({
		addNodeView() {
			return ReactNodeViewRenderer(View)
		},
	})
}

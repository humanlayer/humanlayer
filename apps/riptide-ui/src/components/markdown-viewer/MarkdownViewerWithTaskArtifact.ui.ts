import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import type { CustomLanguageRendererUi, CustomLanguageRenderersUi } from '@humanlayer/ui/markdown-viewer/CodeBlock.ui'
import {
	MarkdownViewer,
	type MarkdownViewerEvents,
	type MarkdownViewerProps,
} from '@humanlayer/ui/markdown-viewer/MarkdownViewer.ui'

import { TaskArtifactViewer } from '@/components/TaskArtifactViewer.ui'

// The port of `riptideLanguageRenderers`. A renderer is drawn from a code block, which knows no session: the chip inside
// the viewer gets no session task and its open-artifact request is dropped (React read both from a context).
const renderTaskArtifact: CustomLanguageRendererUi = (h, { code }) =>
	TaskArtifactViewer(h, {
		key: code,
		props: { code, sessionTaskId: null },
		onEmit: { RequestedOpenArtifact: () => undefined },
	})

export const riptideLanguageRenderersUi: CustomLanguageRenderersUi = new Map([['task-artifact', renderTaskArtifact]])

export type MarkdownViewerWithTaskArtifactProps = Omit<typeof MarkdownViewerProps.Type, 'customLanguageRenderers'>

/**
 * MarkdownViewer with task-artifact code block support: `MarkdownViewerWithTaskArtifact(h, { key?, props, onEmit })`,
 * with the props and events of the base viewer. The editor reads `content` when it is built, so a new `content`
 * starts a new viewer, as React's `key={content}` did.
 */
export const MarkdownViewerWithTaskArtifact = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key?: string | undefined
		readonly props: MarkdownViewerWithTaskArtifactProps
		readonly onEmit?: View.Child.Options<
			MarkdownViewerWithTaskArtifactProps,
			typeof MarkdownViewerEvents.Type,
			Msg
		>['onEmit']
	},
) =>
	MarkdownViewer(h, {
		key: input.key === undefined ? input.props.content : `${input.key}:${input.props.content}`,
		props: { ...input.props, customLanguageRenderers: riptideLanguageRenderersUi },
		onEmit: input.onEmit,
	})

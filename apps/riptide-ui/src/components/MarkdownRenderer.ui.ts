import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import { Effect, Schema } from 'effect'
import type * as AsyncResult from 'effect/reactivity/AsyncResult'

import { reportSentryErrorBoundary } from '@/integrations/sentry/SentryErrorBoundary.ui'

import { RawContentFallback } from './RawContentFallback.ui'

/**
 * Lazy load the Streamdown-replacing renderer (katex and the markdown pipeline live in their own chunk). If the import
 * fails, the load reports it and the child's failure shows the raw text.
 */
const LazyMarkdownRendererFull = Component.lazy('MarkdownRendererFull', () =>
	import('./MarkdownRendererFull.ui')
		.then((module) => module.MarkdownRendererFull)
		.catch((error: unknown) => {
			const message = error instanceof Error ? error.message : String(error)
			Sentry.captureException(error, {
				tags: {
					markdownFallback: 'import-failed',
					component: 'MarkdownRendererFull',
				},
				extra: {
					errorMessage: message,
				},
			})
			throw new Error(`Markdown renderer failed to load: ${message}`)
		}),
)

export const MarkdownRendererProps = Schema.Struct({
	content: Schema.String,
	preserveSingleLineBreaks: Schema.optional(Schema.Boolean),
	preserveXmlTags: Schema.optional(Schema.Boolean),
	streaming: Schema.optional(Schema.Boolean),
	artifactMentions: Schema.optional(Schema.Boolean),
	// `use(SessionDetailContext)?.session.task_id`, read by the artifact elements inside: null outside a session.
	sessionTaskId: Schema.NullOr(Schema.String),
})

// `sessionDetail.artifactPanel.handleArtifactClick(artifactId)`, from the artifact elements inside.
export const MarkdownRendererEvents = UiSchema.TaggedEnum({ RequestedOpenArtifact: { artifactId: Schema.String } })

const MarkdownRendererMessage = UiSchema.TaggedEnum({
	RequestedOpenArtifactFromMarkdown: { artifactId: Schema.String },
	FailedMarkdownRendererFull: { failure: opaque<AsyncResult.Failure<never, unknown>>() },
})

// `componentDidCatch` of the boundary, and the tag its raw fallback set.
const ReportMarkdownFailure = Command.make(
	'app/markdown/ReportMarkdownFailure',
	{ args: { failure: opaque<AsyncResult.Failure<never, unknown>>() } },
	({ failure }) =>
		reportSentryErrorBoundary({ failure, variant: 'markdown', componentName: 'MarkdownRenderer' }).pipe(
			Effect.andThen(
				Effect.sync(() => {
					Sentry.setTag('markdownFallback', 'raw')
				}),
			),
			Effect.as(Component.noop),
		),
)

/**
 * Main MarkdownRenderer component.
 *
 * Layer 1: the markdown renderer (lazy loaded) - GFM, math, code blocks
 * Layer 2: Raw content display - pre-formatted plaintext, while it loads and if it fails
 *
 * Draw it as `MarkdownRenderer(h, { props: { content, preserveSingleLineBreaks?, preserveXmlTags?, streaming?, artifactMentions?, sessionTaskId }, onEmit: { RequestedOpenArtifact: ({ artifactId }) => msg } })`.
 */
export const MarkdownRenderer = Html.component({
	name: 'MarkdownRenderer',
	props: MarkdownRendererProps,
	model: Schema.Struct({}),
	message: MarkdownRendererMessage,
	events: MarkdownRendererEvents,
	restore: false,
}).make({
	init: () => ({}),
	update: {
		RequestedOpenArtifactFromMarkdown: ($, { artifactId }) =>
			$.emit(MarkdownRendererEvents.RequestedOpenArtifact({ artifactId })),
		FailedMarkdownRendererFull: ($, { failure }) => $.run(ReportMarkdownFailure.make({ failure })),
	},
	view: (h) => {
		const { content, preserveSingleLineBreaks, preserveXmlTags, streaming, artifactMentions, sessionTaskId } =
			h.props
		return LazyMarkdownRendererFull(h, {
			props: { content, preserveSingleLineBreaks, preserveXmlTags, streaming, artifactMentions, sessionTaskId },
			onEmit: {
				RequestedOpenArtifact: ({ artifactId }) =>
					MarkdownRendererMessage.RequestedOpenArtifactFromMarkdown({ artifactId }),
			},
			onFailure: (failure) => MarkdownRendererMessage.FailedMarkdownRendererFull({ failure }),
			fallback: () => RawContentFallback(h, { content }),
		})
	},
})

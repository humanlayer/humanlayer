import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Dialog, DialogContent } from '@humanlayer/ui/components/dialog.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Match, Schema, Stream } from 'effect'
import { Expand, LoaderCircle } from 'lucide'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { noTaskArtifactUrl, type TaskArtifactUrl, taskArtifactUrlStream } from '@/hooks/useTaskArtifactUrl.ui'
import { getArtifactDisplayName, isImageFileName, toTaskArtifactReference } from '@/lib/task-artifact-path'

import { ArtifactImagePreview, TaskArtifactInline } from './TaskArtifactInline.ui'

const IFRAME_SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox'

const ArtifactLoading = <Msg>(h: Html.H<Msg>, input: { readonly class?: string | undefined }) =>
	h.div
		.class(cn('flex items-center justify-center gap-2 bg-muted/50 rounded p-4 min-h-[100px]', input.class))
		.children(
			Icon(h, 'LoaderCircle', LoaderCircle, { class: 'h-4 w-4 animate-spin text-muted-foreground' }),
			h.span.class('text-sm text-muted-foreground').children('Loading artifact…'),
		)

const ArtifactError = <Msg>(
	h: Html.H<Msg>,
	input: { readonly filePath: string; readonly message: string; readonly class?: string | undefined },
) =>
	h.div
		.class(cn('text-xs font-mono bg-muted/50 rounded p-2 overflow-auto', input.class))
		.children(
			h.pre.class('whitespace-pre-wrap text-muted-foreground').children(input.filePath),
			h.div
				.class('text-[10px] text-muted-foreground/60 italic')
				.style({ marginTop: '8px', marginBottom: '8px', marginLeft: '12px' })
				.children(input.message),
		)

export const TaskArtifactViewerProps = Schema.Struct({
	// File path to the artifact. Can be passed as `code` (from TipTap) or `filePath`.
	code: Schema.optional(Schema.String),
	filePath: Schema.optional(Schema.String),
	class: Schema.optional(Schema.String),
	// `use(SessionDetailContext)?.session.task_id` for the chip inside: null outside a session.
	sessionTaskId: Schema.NullOr(Schema.String),
})

// `sessionDetail.artifactPanel.handleArtifactClick(artifactId)`, from the chip inside.
export const TaskArtifactViewerEvents = UiSchema.TaggedEnum({ RequestedOpenArtifact: { artifactId: Schema.String } })

const TaskArtifactViewerMessage = UiSchema.TaggedEnum({
	ChangedSync: { available: Schema.Boolean },
	ChangedArtifactUrl: { value: opaque<TaskArtifactUrl>() },
	ClickedExpand: {},
	RequestedCloseFullscreen: {},
	RequestedOpenArtifactInline: { artifactId: Schema.String },
})
const Msg = TaskArtifactViewerMessage

const Viewer = UiSchema.TaggedEnum({
	Error: { message: Schema.String },
	Loading: {},
	Inline: {},
	Image: { url: Schema.String, fileName: Schema.String },
	Iframe: { url: Schema.String, fileName: Schema.String, renderKey: Schema.String },
})
type Viewer = typeof Viewer.Type

// What `SyncedTaskArtifactViewer` drew for what the lookup returned, in the order it checked.
const viewerOf = (read: TaskArtifactUrl, fileName: string): Viewer => {
	const { artifact, url, isLoading, error } = read
	if (error) {
		return Viewer.Error({ message: error.message })
	}
	if (isLoading) {
		return Viewer.Loading()
	}
	if (!artifact) {
		return Viewer.Error({ message: 'artifact not found or not synced' })
	}
	if (!url) {
		return Viewer.Inline()
	}
	if (isImageFileName(fileName)) {
		return Viewer.Image({ url, fileName })
	}
	return Viewer.Iframe({ url, fileName, renderKey: artifact.last_updated_at?.toString() ?? '' })
}

// Renders HTML and other artifact files from the task directory in a sandboxed iframe with fullscreen support. Without a
// sync it shows the path as code, so a shared reader makes no authenticated lookup.
// Draw it as `TaskArtifactViewer(h, { props: { code?, filePath?, class?, sessionTaskId }, onEmit: { RequestedOpenArtifact } })`.
export const TaskArtifactViewer = Html.component({
	name: 'TaskArtifactViewer',
	props: TaskArtifactViewerProps,
	model: Schema.Struct({
		hasSync: Schema.Boolean,
		urlRead: opaque<TaskArtifactUrl>(),
		isFullscreenOpen: Schema.Boolean,
	}),
	message: TaskArtifactViewerMessage,
	events: TaskArtifactViewerEvents,
	restore: false,
}).make({
	init: () => ({
		hasSync: hasBridge(SyncBridge) && readBridge(SyncBridge) !== null,
		urlRead: noTaskArtifactUrl,
		isFullscreenOpen: false,
	}),
	update: {
		ChangedSync: ($, { available }) => $.evolve({ hasSync: available }),
		ChangedArtifactUrl: ($, { value }) => $.evolve({ urlRead: value }),
		ClickedExpand: ($) => $.evolve({ isFullscreenOpen: true }),
		RequestedCloseFullscreen: ($) => $.evolve({ isFullscreenOpen: false }),
		RequestedOpenArtifactInline: ($, { artifactId }) =>
			$.emit(TaskArtifactViewerEvents.RequestedOpenArtifact({ artifactId })),
	},
	subscriptions: ({ props, model }) => {
		const reference = toTaskArtifactReference(props.code ?? props.filePath ?? '')
		return [
			Subscription.make(
				'sync',
				bridgeStream(SyncBridge).pipe(
					Stream.map((sync) => sync !== null),
					Stream.changes,
					Stream.map((available) => Msg.ChangedSync({ available })),
				),
			),
			model.hasSync &&
				Subscription.make(
					'task-artifact-url',
					[reference.fileName, reference.taskSlug ?? null, reference.taskId ?? null],
					([fileName, taskSlug, taskId]) =>
						taskArtifactUrlStream({
							fileName,
							taskSlug: taskSlug ?? undefined,
							taskId: taskId ?? undefined,
						}).pipe(Stream.map((value) => Msg.ChangedArtifactUrl({ value }))),
				),
			// The boundary lived in the iframe branch: it is gone with it.
			model.hasSync &&
				model.isFullscreenOpen &&
				Viewer.is('Iframe')(viewerOf(model.urlRead, reference.fileName)) &&
				Subscription.make(
					'scope',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.ARTIFACT_FULLSCREEN,
						rootScopeDisabled: true,
						componentName: 'TaskArtifactViewer.IframeFullscreen',
					}),
				),
		]
	},
	view: (h, model) => {
		const { code, filePath: filePathProp, sessionTaskId } = h.props
		if (!model.hasSync) {
			return h.pre
				.class(
					cn(
						'whitespace-pre-wrap rounded bg-muted/50 p-2 text-xs font-mono text-muted-foreground',
						h.props.class,
					),
				)
				.children(h.code.children(code ?? filePathProp ?? ''))
		}

		const filePath = code ?? filePathProp ?? ''
		const { fileName } = toTaskArtifactReference(filePath)
		const viewer = viewerOf(model.urlRead, fileName)

		return Match.value(viewer).pipe(
			Match.tagsExhaustive({
				Error: ({ message }) => ArtifactError(h, { filePath, message, class: h.props.class }),
				Loading: () => ArtifactLoading(h, { class: h.props.class }),
				Inline: () =>
					TaskArtifactInline(h, {
						props: { path: filePath, sessionTaskId },
						onEmit: {
							RequestedOpenArtifact: ({ artifactId }) => Msg.RequestedOpenArtifactInline({ artifactId }),
						},
					}),
				Image: ({ url, fileName: imageName }) =>
					ArtifactImagePreview(h, {
						props: { url, alt: getArtifactDisplayName(imageName), class: h.props.class },
					}),
				Iframe: ({ url, fileName: iframeName, renderKey }) =>
					Dialog(h, {
						props: { open: model.isFullscreenOpen },
						onEmit: {
							RequestedOpen: () => undefined,
							RequestedClose: () => Msg.RequestedCloseFullscreen(),
						},
						view: (dialog) =>
							h.div.class(cn('relative overflow-hidden', h.props.class)).children(
								h.iframe
									.key(renderKey)
									.attrs({ src: url, title: iframeName, sandbox: IFRAME_SANDBOX })
									.class('w-full h-[500px] border-0'),
								h.div
									.class('absolute right-2 top-8')
									.attr('contenteditable', 'false')
									.children(
										Button(h, {
											variant: 'ghost',
											size: 'icon',
											class: 'h-6 w-6 bg-background/80 hover:bg-background',
										})
											.attr('aria-label', 'Expand to fullscreen')
											// `e.stopPropagation()` on both: the host gives each event to the innermost handler only.
											.on('click', Msg.ClickedExpand())
											.on('mousedown', () => undefined)
											.children(
												Icon(h, 'Expand', Expand, {
													class: 'h-3.5 w-3.5 text-accent hover:text-accent/80 transition-colors',
												}),
											),
									),
								DialogContent(h, dialog, {
									class: '!max-w-[95vw] !w-[95vw] !h-[95vh] !p-2 !gap-0 overflow-hidden',
									children: [
										h.iframe
											.key(renderKey)
											.attrs({
												src: url,
												title: iframeName,
												sandbox: IFRAME_SANDBOX,
												tabindex: '-1',
											})
											.class('w-full h-full border-0'),
									],
								}),
							),
					}),
			}),
		)
	},
})

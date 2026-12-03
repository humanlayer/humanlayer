import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Dialog, DialogContent } from '@humanlayer/ui/components/dialog.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Match, Schema, Stream } from 'effect'
import { Expand, Loader2 } from 'lucide'

import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { pathParamStream } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import {
	type ArtifactRouteTaskId,
	artifactRouteTaskIdStream,
	noArtifactRouteTaskId,
} from '@/hooks/useArtifactRouteTaskId.ui'
import { noTaskArtifactUrl, type TaskArtifactUrl, taskArtifactUrlStream } from '@/hooks/useTaskArtifactUrl.ui'

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp'])

export function isImageFile(fileName: string): boolean {
	const ext = fileName.toLowerCase().slice(fileName.lastIndexOf('.'))
	return IMAGE_EXTENSIONS.has(ext)
}

export function extractFileName(filePath: string): string {
	const trimmed = filePath.trim()
	const taskPathMatch = trimmed.match(/\.humanlayer\/tasks\/[^/]+\/(.+)$/)
	if (taskPathMatch) {
		const [, captured] = taskPathMatch
		if (captured !== undefined) {
			return captured
		}
	}
	return trimmed
}

const IFRAME_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox'

const ArtifactLoading = <Msg>(h: Html.H<Msg>, input: { readonly class?: string | undefined }) =>
	h.div
		.class(cn('flex items-center justify-center gap-2 bg-muted/50 rounded p-4 min-h-[100px]', input.class))
		.children(
			Icon(h, 'Loader2', Loader2, { class: 'h-4 w-4 animate-spin text-muted-foreground' }),
			h.span.class('text-sm text-muted-foreground').children('Loading artifact...'),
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
})

const TaskArtifactViewerMessage = UiSchema.TaggedEnum({
	ChangedArtifactId: { artifactId: Schema.NullOr(Schema.String) },
	ChangedTaskId: { read: opaque<ArtifactRouteTaskId>() },
	ChangedArtifactUrl: { value: opaque<TaskArtifactUrl>() },
	ClickedExpand: {},
	RequestedCloseFullscreen: {},
})
const Msg = TaskArtifactViewerMessage

const Viewer = UiSchema.TaggedEnum({
	Error: { message: Schema.String },
	Loading: {},
	Image: { url: Schema.String },
	Iframe: { url: Schema.String, renderKey: Schema.String },
})
type Viewer = typeof Viewer.Type

// What the React component drew for what the lookups returned, in the order it checked.
const viewerOf = (input: {
	readonly artifactId: string | null
	readonly taskRead: ArtifactRouteTaskId
	readonly urlRead: TaskArtifactUrl
	readonly isImage: boolean
}): Viewer => {
	const { artifact, url, isLoading, error } = input.urlRead
	if (error) {
		return Viewer.Error({ message: error.message })
	}
	if (isLoading || input.taskRead.isLoading) {
		return Viewer.Loading()
	}
	if (!input.artifactId) {
		return Viewer.Error({ message: 'could not determine artifact ID' })
	}
	if (!input.taskRead.taskId) {
		return Viewer.Error({ message: 'could not determine task ID' })
	}
	if (!artifact) {
		return Viewer.Error({ message: 'artifact not found or not synced' })
	}
	if (!url) {
		return Viewer.Error({ message: 'artifact preview not available' })
	}
	if (input.isImage) {
		return Viewer.Image({ url })
	}
	return Viewer.Iframe({ url, renderKey: artifact.last_updated_at?.toString() ?? '' })
}

// Renders HTML and image artifacts in a sandboxed iframe. Only supports /artifacts/:artifactId routes.
// Draw it as `TaskArtifactViewer(h, { props: { code?, filePath?, class? } })`. The fullscreen dialog is drawn inside the
// viewer's element (a top-layer dialog adds nothing to the layout), where React drew it as the viewer's sibling.
export const TaskArtifactViewer = Html.component({
	name: 'TaskArtifactViewer',
	props: TaskArtifactViewerProps,
	model: Schema.Struct({
		artifactId: Schema.NullOr(Schema.String),
		taskRead: opaque<ArtifactRouteTaskId>(),
		urlRead: opaque<TaskArtifactUrl>(),
		isFullscreenOpen: Schema.Boolean,
	}),
	message: TaskArtifactViewerMessage,
	restore: false,
}).make({
	init: () => ({
		artifactId: null,
		taskRead: noArtifactRouteTaskId,
		urlRead: noTaskArtifactUrl,
		isFullscreenOpen: false,
	}),
	update: {
		ChangedArtifactId: ($, { artifactId }) => $.evolve({ artifactId }),
		ChangedTaskId: ($, { read }) => $.evolve({ taskRead: read }),
		ChangedArtifactUrl: ($, { value }) => $.evolve({ urlRead: value }),
		ClickedExpand: ($) => $.evolve({ isFullscreenOpen: true }),
		RequestedCloseFullscreen: ($) => $.evolve({ isFullscreenOpen: false }),
	},
	subscriptions: ({ props, model }) => {
		const fileName = extractFileName(props.code ?? props.filePath ?? '')
		const viewer = viewerOf({
			artifactId: model.artifactId,
			taskRead: model.taskRead,
			urlRead: model.urlRead,
			isImage: isImageFile(fileName),
		})
		return [
			Subscription.make(
				'artifact-id',
				pathParamStream('artifactId').pipe(
					Stream.map((id) => Msg.ChangedArtifactId({ artifactId: id ?? null })),
				),
			),
			Subscription.make(
				'task-id',
				artifactRouteTaskIdStream().pipe(Stream.map((read) => Msg.ChangedTaskId({ read }))),
			),
			Subscription.make('task-artifact-url', [model.taskRead.taskId ?? null, fileName], ([taskId, name]) =>
				taskArtifactUrlStream(taskId ?? undefined, name).pipe(
					Stream.map((value) => Msg.ChangedArtifactUrl({ value })),
				),
			),
			// The boundary lived in the image and iframe branches: it is gone with them.
			model.isFullscreenOpen &&
				Viewer.is('Image')(viewer) &&
				Subscription.make(
					'image-scope',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.ARTIFACT_FULLSCREEN,
						rootScopeDisabled: true,
						componentName: 'TaskArtifactViewer.ImageFullscreen',
					}),
				),
			model.isFullscreenOpen &&
				Viewer.is('Iframe')(viewer) &&
				Subscription.make(
					'iframe-scope',
					hotkeyScopeStream({
						scope: HOTKEY_SCOPES.ARTIFACT_FULLSCREEN,
						rootScopeDisabled: true,
						componentName: 'TaskArtifactViewer.IframeFullscreen',
					}),
				),
		]
	},
	view: (h, model) => {
		const filePath = h.props.code ?? h.props.filePath ?? ''
		const fileName = extractFileName(filePath)
		const viewer = viewerOf({
			artifactId: model.artifactId,
			taskRead: model.taskRead,
			urlRead: model.urlRead,
			isImage: isImageFile(fileName),
		})
		const dialogEvents = {
			RequestedOpen: () => undefined,
			RequestedClose: () => Msg.RequestedCloseFullscreen(),
		}
		// `e.stopPropagation()` on click and mousedown: the host gives each event to the innermost handler only.
		const expandButton = (iconClass: string) =>
			Button(h, {
				variant: 'ghost',
				size: 'icon',
				class: 'h-6 w-6 bg-background/80 hover:bg-background',
			})
				.on('click', Msg.ClickedExpand())
				.on('mousedown', () => undefined)
				.children(Icon(h, 'Expand', Expand, { class: iconClass }))

		return Match.value(viewer).pipe(
			Match.tagsExhaustive({
				Error: ({ message }) => ArtifactError(h, { filePath, message, class: h.props.class }),
				Loading: () => ArtifactLoading(h, { class: h.props.class }),
				Image: (image) =>
					Dialog(h, {
						props: { open: model.isFullscreenOpen },
						onEmit: dialogEvents,
						view: (dialog) =>
							h.div.class(cn('relative overflow-hidden group', h.props.class)).children(
								h.img.attrs({ src: image.url, alt: fileName }).class('max-w-full rounded'),
								h.div
									.class(
										'absolute right-2 top-8 opacity-0 group-hover:opacity-100 transition-opacity',
									)
									.attr('contenteditable', 'false')
									.children(
										expandButton(
											'h-3.5 w-3.5 text-muted-foreground hover:text-foreground transition-colors',
										),
									),
								DialogContent(h, dialog, {
									class: '!max-w-[95vw] !w-[95vw] !h-[95vh] !p-2 !gap-0 overflow-hidden flex items-center justify-center',
									children: [
										h.img
											.attrs({ src: image.url, alt: fileName })
											.class('max-w-full max-h-full object-contain'),
									],
								}),
							),
					}),
				Iframe: (iframe) =>
					Dialog(h, {
						props: { open: model.isFullscreenOpen },
						onEmit: dialogEvents,
						view: (dialog) =>
							h.div.class(cn('relative border border-border overflow-hidden', h.props.class)).children(
								h.iframe
									.key(iframe.renderKey)
									.attrs({ src: iframe.url, title: fileName, sandbox: IFRAME_SANDBOX })
									.class('w-full h-[300px] border-0'),
								h.div
									.class('absolute right-2 top-8')
									.attr('contenteditable', 'false')
									.children(
										expandButton('h-3.5 w-3.5 text-accent hover:text-accent/80 transition-colors'),
									),
								DialogContent(h, dialog, {
									class: '!max-w-[95vw] !w-[95vw] !h-[95vh] !p-2 !gap-0 overflow-hidden',
									children: [
										h.iframe
											.key(iframe.renderKey)
											.attrs({
												src: iframe.url,
												title: fileName,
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

import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Dialog, DialogContent } from '@humanlayer/ui/components/dialog.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Effect, Schema, Stream } from 'effect'
import { Expand, FileText, Image as ImageIconData, ImageOff } from 'lucide'

import { SyncBridge } from '@/effect-ui/bridge-keys'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import {
	noTaskArtifactUrl,
	type TaskArtifactMetadata,
	type TaskArtifactUrl,
	taskArtifactUrlStream,
} from '@/hooks/useTaskArtifactUrl.ui'
import {
	getArtifactDisplayName,
	isImageFileName,
	parseTaskArtifactPath,
	toTaskArtifactReference,
} from '@/lib/task-artifact-path'

export const chipClassName =
	'mx-0.5 inline-flex max-w-full items-center gap-1 border px-1.5 py-0.5 align-middle font-mono text-[0.875em] font-medium'
export const resolvedChipClassName = cn(
	chipClassName,
	'cursor-pointer border-accent bg-accent/10 text-accent hover:bg-accent/20',
)

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

/* ------------------------------------------------------------------------------------------------ */
/* The image preview                                                                                   */
/* ------------------------------------------------------------------------------------------------ */

export const ArtifactImagePreviewProps = Schema.Struct({
	url: Schema.String,
	alt: Schema.String,
	class: Schema.optional(Schema.String),
	imageClass: Schema.optional(Schema.String),
})

const ArtifactImagePreviewMessage = UiSchema.TaggedEnum({
	ClickedExpand: {},
	RequestedCloseFullscreen: {},
})

// Spans only, so the preview can sit inside a markdown paragraph. Top-aligned inline-block, because rows align their
// icon on the first text baseline and a block image has none. The fullscreen dialog has no trigger and is drawn inside
// the root span while it is open.
// Draw it as `ArtifactImagePreview(h, { props: { url, alt, class?, imageClass? } })`.
export const ArtifactImagePreview = Html.component({
	name: 'ArtifactImagePreview',
	props: ArtifactImagePreviewProps,
	model: Schema.Struct({ isFullscreenOpen: Schema.Boolean }),
	message: ArtifactImagePreviewMessage,
	restore: false,
}).make({
	init: () => ({ isFullscreenOpen: false }),
	update: {
		ClickedExpand: ($) => $.evolve({ isFullscreenOpen: true }),
		RequestedCloseFullscreen: ($) => $.evolve({ isFullscreenOpen: false }),
	},
	subscriptions: ({ model }) => [
		model.isFullscreenOpen &&
			Subscription.make(
				'scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.ARTIFACT_FULLSCREEN,
					rootScopeDisabled: true,
					componentName: 'ArtifactImagePreview.Fullscreen',
				}),
			),
	],
	view: (h, model) => {
		const { url, alt } = h.props
		return Dialog(h, {
			props: { open: model.isFullscreenOpen },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => ArtifactImagePreviewMessage.RequestedCloseFullscreen(),
			},
			view: (dialog) =>
				h.span.class(cn('group relative inline-block max-w-full align-top', h.props.class)).children(
					h.img
						.attrs({ src: url, alt, title: alt })
						.class(cn('max-w-full rounded align-top', h.props.imageClass)),
					h.span
						.class('absolute right-2 top-2 opacity-0 transition-opacity group-hover:opacity-100')
						.attr('contenteditable', 'false')
						.children(
							Button(h, {
								variant: 'ghost',
								size: 'icon',
								class: 'h-6 w-6 bg-background/80 hover:bg-background',
							})
								.attr('aria-label', 'Expand to fullscreen')
								// `e.stopPropagation()` on both: the host gives each event to the innermost handler only.
								.on('click', ArtifactImagePreviewMessage.ClickedExpand())
								.on('mousedown', () => undefined)
								.children(
									Icon(h, 'Expand', Expand, {
										class: 'h-3.5 w-3.5 text-muted-foreground transition-colors hover:text-foreground',
									}),
								),
						),
					DialogContent(h, dialog, {
						class: '!max-w-[95vw] !w-[95vw] !h-[95vh] !p-2 !gap-0 overflow-hidden flex items-center justify-center',
						children: [h.img.attrs({ src: url, alt }).class('max-w-full max-h-full object-contain')],
					}),
				),
		})
	},
})

/* ------------------------------------------------------------------------------------------------ */
/* The chip                                                                                            */
/* ------------------------------------------------------------------------------------------------ */

const taskLinkOptions = (taskId: string, artifactId: string) =>
	({ to: '/tasks/$taskId', params: { taskId }, search: { artifactId } }) as const

const ArtifactChip = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly path: string
		readonly label: string
		readonly isImage: boolean
		readonly artifact: TaskArtifactMetadata | undefined
		/** `SessionDetailContext`'s session task, when the chip sits in a session. */
		readonly sessionTaskId: string | null
		readonly onOpenArtifact: (artifactId: string) => Msg
		readonly onFollowLink: (taskId: string, artifactId: string) => Msg
	},
) => {
	const { path, label, isImage, artifact, sessionTaskId } = input
	const content = [
		isImage
			? Icon(h, 'Image', ImageIconData, { class: 'h-3.5 w-3.5 shrink-0' }).key('icon')
			: Icon(h, 'FileText', FileText, { class: 'h-3.5 w-3.5 shrink-0' }).key('icon'),
		h.span.key('label').class('truncate').children(label),
	]

	if (!artifact?.task_id) {
		return h.span
			.class(cn(chipClassName, 'border-border text-muted-foreground'))
			.attr('title', `Could not find ${path} in the task's artifacts`)
			.attr('data-testid', 'task-artifact-chip')
			.children(content)
	}

	if (sessionTaskId !== null && sessionTaskId === artifact.task_id) {
		return h.button
			.attr('type', 'button')
			.class(resolvedChipClassName)
			.attr('title', path)
			.attr('aria-label', `Open ${label}`)
			.attr('data-testid', 'task-artifact-chip')
			.on('click', input.onOpenArtifact(artifact.id))
			.children(content)
	}

	const { task_id: taskId, id: artifactId } = artifact
	return h.a
		.attr('href', hrefOf(taskLinkOptions(taskId, artifactId)))
		.class(resolvedChipClassName)
		.attr('title', path)
		.attr('aria-label', `Open ${label}`)
		.attr('data-testid', 'task-artifact-chip')
		.on('click', (click) => (isPlainLeftClick(click) ? input.onFollowLink(taskId, artifactId) : undefined), {
			preventDefault: true,
		})
		.children(content)
}

const HostImageChip = <Msg>(h: Html.H<Msg>, input: { readonly path: string }) =>
	h.span
		.class(cn(chipClassName, 'border-border text-muted-foreground'))
		.attr('title', `${input.path} is on the host. Only images in the task's artifacts can be shown here.`)
		.attr('data-testid', 'host-image-chip')
		.children(
			Icon(h, 'ImageOff', ImageOff, { class: 'h-3.5 w-3.5 shrink-0' }).key('icon'),
			h.span.key('label').class('truncate').children(getArtifactDisplayName(input.path)),
		)

/* ------------------------------------------------------------------------------------------------ */
/* The reference                                                                                       */
/* ------------------------------------------------------------------------------------------------ */

export const TaskArtifactInlineProps = Schema.Struct({
	path: Schema.String,
	alt: Schema.optional(Schema.String),
	// `use(SessionDetailContext)?.session.task_id`: null outside a session.
	sessionTaskId: Schema.NullOr(Schema.String),
})

// `sessionDetail.artifactPanel.handleArtifactClick(artifactId)`.
export const TaskArtifactInlineEvents = UiSchema.TaggedEnum({ RequestedOpenArtifact: { artifactId: Schema.String } })

const TaskArtifactInlineMessage = UiSchema.TaggedEnum({
	ChangedArtifactUrl: { value: opaque<TaskArtifactUrl>() },
	RequestedOpenArtifactChip: { artifactId: Schema.String },
	ClickedArtifactLink: { taskId: Schema.String, artifactId: Schema.String },
})

const FollowArtifactLink = Command.make(
	'app/task-artifact-inline/FollowArtifactLink',
	{ args: { taskId: Schema.String, artifactId: Schema.String } },
	({ taskId, artifactId }) => navigate(taskLinkOptions(taskId, artifactId)).pipe(Effect.as(Component.noop)),
)

// Image artifacts render as a preview; everything else, or an image that is not synced, as a chip.
// Draw it as `TaskArtifactInline(h, { props: { path, alt?, sessionTaskId }, onEmit: { RequestedOpenArtifact } })`.
export const TaskArtifactInline = Html.component({
	name: 'TaskArtifactInline',
	props: TaskArtifactInlineProps,
	model: Schema.Struct({ urlRead: opaque<TaskArtifactUrl>() }),
	message: TaskArtifactInlineMessage,
	events: TaskArtifactInlineEvents,
	restore: false,
}).make({
	init: () => ({ urlRead: noTaskArtifactUrl }),
	update: {
		ChangedArtifactUrl: ($, { value }) => $.evolve({ urlRead: value }),
		RequestedOpenArtifactChip: ($, { artifactId }) =>
			$.emit(TaskArtifactInlineEvents.RequestedOpenArtifact({ artifactId })),
		ClickedArtifactLink: ($, { taskId, artifactId }) =>
			$.evolve({}).run(FollowArtifactLink.make({ taskId, artifactId })),
	},
	subscriptions: ({ props }) => {
		const reference = toTaskArtifactReference(props.path)
		return [
			Subscription.make(
				'task-artifact-url',
				[reference.fileName, reference.taskSlug ?? null, reference.taskId ?? null],
				([fileName, taskSlug, taskId]) =>
					taskArtifactUrlStream({
						fileName,
						taskSlug: taskSlug ?? undefined,
						taskId: taskId ?? undefined,
					}).pipe(Stream.map((value) => TaskArtifactInlineMessage.ChangedArtifactUrl({ value }))),
			),
		]
	},
	view: (h, model) => {
		const { path, alt, sessionTaskId } = h.props
		const reference = toTaskArtifactReference(path)
		const label = getArtifactDisplayName(reference.fileName)
		const isImage = isImageFileName(reference.fileName)
		const { artifact, url } = model.urlRead

		if (isImage && url) {
			return ArtifactImagePreview(h, { props: { url, alt: alt || label, imageClass: 'max-h-96' } })
		}

		return ArtifactChip(h, {
			path,
			label,
			isImage,
			artifact,
			sessionTaskId,
			onOpenArtifact: (artifactId) => TaskArtifactInlineMessage.RequestedOpenArtifactChip({ artifactId }),
			onFollowLink: (taskId, artifactId) => TaskArtifactInlineMessage.ClickedArtifactLink({ taskId, artifactId }),
		})
	},
})

/* ------------------------------------------------------------------------------------------------ */
/* The markdown element                                                                                */
/* ------------------------------------------------------------------------------------------------ */

// What `TaskArtifactMarkdownElement(props)` read from the markdown element's props: `path` is `''` unless a string, `alt` is undefined unless a string.
export const TaskArtifactMarkdownElementProps = TaskArtifactInlineProps

const MarkdownElementMessage = UiSchema.TaggedEnum({
	ChangedSync: { available: Schema.Boolean },
	RequestedOpenArtifactInline: { artifactId: Schema.String },
})

// Markdown `task-artifact-image` / `task-artifact-mention` elements carry the original path.
// Draw it as `TaskArtifactMarkdownElement(h, { props: { path, alt?, sessionTaskId }, onEmit: { RequestedOpenArtifact } })`.
export const TaskArtifactMarkdownElement = Html.component({
	name: 'TaskArtifactMarkdownElement',
	props: TaskArtifactMarkdownElementProps,
	model: Schema.Struct({ hasSync: Schema.Boolean }),
	message: MarkdownElementMessage,
	events: TaskArtifactInlineEvents,
	restore: false,
}).make({
	init: () => ({ hasSync: hasBridge(SyncBridge) && readBridge(SyncBridge) !== null }),
	update: {
		ChangedSync: ($, { available }) => $.evolve({ hasSync: available }),
		RequestedOpenArtifactInline: ($, { artifactId }) =>
			$.emit(TaskArtifactInlineEvents.RequestedOpenArtifact({ artifactId })),
	},
	subscriptions: () => [
		Subscription.make(
			'sync',
			bridgeStream(SyncBridge).pipe(
				Stream.map((sync) => sync !== null),
				Stream.changes,
				Stream.map((available) => MarkdownElementMessage.ChangedSync({ available })),
			),
		),
	],
	view: (h, model) => {
		const { path, alt, sessionTaskId } = h.props
		if (!parseTaskArtifactPath(path)) {
			return HostImageChip(h, { path })
		}
		if (!model.hasSync) {
			return h.code.children(path)
		}
		return TaskArtifactInline(h, {
			props: { path, alt, sessionTaskId },
			onEmit: {
				RequestedOpenArtifact: ({ artifactId }) =>
					MarkdownElementMessage.RequestedOpenArtifactInline({ artifactId }),
			},
		})
	},
})

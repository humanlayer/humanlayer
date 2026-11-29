import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema, Stream } from 'effect'
import { ExternalLink } from 'lucide'

import { noTaskArtifactUrl, type TaskArtifactUrl, taskArtifactUrlStream } from '@/hooks/useTaskArtifactUrl.ui'
import { getArtifactDisplayName, isImageFileName, toTaskArtifactReference } from '@/lib/task-artifact-path'
import { openInTaskEffect } from '@/minimalist/lib/thread-panel.ui'

const TaskArtifactEmbedMessage = UiSchema.TaggedEnum({
	ChangedArtifactUrl: { artifactUrl: opaque<TaskArtifactUrl>() },
	ClickedName: {},
})

const OpenInTask = Command.make(
	'app/minimalist/OpenEmbedInTask',
	{ args: { taskId: Schema.String, artifactId: Schema.String } },
	({ taskId, artifactId }) => openInTaskEffect(taskId, { artifactId }).pipe(Effect.as(Component.noop)),
)

/**
 * A file from a task's directory shown in place: an image as itself, HTML and other files
 * in a sandboxed frame. The name opens the file in its task's side panel.
 *   TaskArtifactEmbed(h, { key: path, props: { path } })
 */
export const TaskArtifactEmbed = Html.component({
	name: 'MinimalistTaskArtifactEmbed',
	props: Schema.Struct({ path: Schema.String }),
	model: Schema.Struct({ artifactUrl: opaque<TaskArtifactUrl>() }),
	message: TaskArtifactEmbedMessage,
	events: UiSchema.TaggedEnum({}),
}).make({
	init: () => ({ artifactUrl: noTaskArtifactUrl }),
	update: {
		ChangedArtifactUrl: ($, { artifactUrl }) => $.evolve({ artifactUrl }),
		ClickedName: ($) => {
			const { artifact } = $.model.artifactUrl
			return artifact?.task_id
				? $.run(OpenInTask.make({ taskId: artifact.task_id, artifactId: artifact.id }))
				: $.model
		},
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
					}).pipe(Stream.map((artifactUrl) => TaskArtifactEmbedMessage.ChangedArtifactUrl({ artifactUrl }))),
			),
		]
	},
	view: (h, { artifactUrl }) => {
		const { path } = h.props
		const reference = toTaskArtifactReference(path)
		const { artifact, url, isLoading, error } = artifactUrl
		const name = getArtifactDisplayName(reference.fileName)
		const taskId = artifact?.task_id

		const head = h.div.class('embed-head').children(
			artifact && taskId
				? h.button
						.attrs({ type: 'button', title: `Open ${name}` })
						.class('embed-name')
						.on('click', TaskArtifactEmbedMessage.ClickedName())
						.children(name)
				: h.span.attr('title', path).class('embed-name').children(name),
			url
				? h.a
						.attrs({ href: url, target: '_blank', rel: 'noreferrer', title: 'Open in a new tab' })
						.class('iconbtn')
						.children(Icon(h, 'ExternalLink', ExternalLink, { class: 'i sm', strokeWidth: 1.6 }))
				: null,
		)

		if (error || (!isLoading && !artifact)) {
			return h.div
				.class('embed')
				.children(
					head,
					h.div
						.class('embed-note')
						.children(error ? 'Could not load this file.' : 'This file has not synced yet.'),
				)
		}
		if (isLoading || !artifact) {
			return h.div.class('embed embed-wait').children(head)
		}
		// Documents stored as text have no file to show; the name opens them.
		if (!url) {
			return h.div.class('embed').children(head)
		}
		if (isImageFileName(reference.fileName)) {
			return h.div.class('embed').children(head, h.img.attrs({ src: url, alt: name }).class('embed-image'))
		}
		const frame = h.iframe
			.attrs({ src: url, title: name, sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox' })
			.class('embed-frame')
		const stamp = artifact.last_updated_at?.toString()
		return h.div.class('embed').children(head, stamp === undefined ? frame : frame.key(stamp))
	},
})

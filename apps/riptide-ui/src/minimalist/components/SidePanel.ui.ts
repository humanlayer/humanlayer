import { Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Task } from '@humanlayer/db/tables/tasks'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Schema, Stream } from 'effect'
import { FileDiff, FileText, GitPullRequest, Image, Maximize2, Minimize2, PanelRightClose } from 'lucide'

import { TaskDiffProvider } from '@/components/diffs/task-diff-context.ui'
import { TaskDiffVisibilityStoreProvider } from '@/components/diffs/TaskDiffScope.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { artifactName, isImageArtifact, isListedArtifact, isPromptArtifact } from '@/minimalist/lib/artifacts'
import { isMinimalistDark, systemDarkStream } from '@/minimalist/lib/color-scheme.ui'
import { canReview } from '@/minimalist/lib/data.ui'
import { type TaskPullRequest, taskPullRequestStream } from '@/minimalist/lib/pull-requests.ui'
import { shortcutHint } from '@/minimalist/lib/shortcuts'
import type { PanelRequest, PanelTab } from '@/minimalist/lib/thread-panel.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'

import { ArtifactView } from './ArtifactPanel.ui'
import { PullRequestPanel } from './PullRequestPanel.ui'
import { ResizeHandle } from './ResizeHandle.ui'
import { ReviewPanel } from './ReviewPanel.ui'
import { RovingKeys } from './SettingsControls.ui'

export const SidePanelProps = Schema.Struct({
	task: opaque<Task>(),
	/** The tab to show until one is picked: what the agent just changed. */
	preferred: opaque<PanelTab | null>(),
	/**
	 * A tab asked for by a link, the palette or a Review button. Each new request object
	 * wins over the tab you picked, even when it asks for the same tab again.
	 */
	requested: opaque<PanelRequest | null>(),
	sessionId: Schema.String,
	artifacts: opaque<ReadonlyArray<TaskArtifact>>(),
})
type SidePanelProps = typeof SidePanelProps.Type

export const SidePanelEvents = UiSchema.TaggedEnum({ RequestedClose: {} })

export const SidePanelMessage = UiSchema.TaggedEnum({
	ChangedPullRequest: { pullRequest: opaque<TaskPullRequest>() },
	ChangedSystemDark: { systemDark: Schema.Boolean },
	// Once opened, Review stays mounted behind the other tabs, so line comments you haven't sent survive a look at a document.
	ReachedReviewTab: {},
	ClickedTab: { tab: opaque<PanelTab>() },
	ClickedWiden: {},
	ClickedClose: {},
	RequestedToastReview: { text: Schema.String },
	RequestedToastPullRequest: { text: Schema.String },
})

const SidePanelModel = Schema.Struct({
	pullRequest: opaque<TaskPullRequest>(),
	systemDark: Schema.Boolean,
	// The tab you picked, and the request it already answers: a request that is not this one is new and wins.
	chosen: Schema.NullOr(opaque<PanelTab>()),
	seen: opaque<PanelRequest | null>(),
	reviewOpened: Schema.Boolean,
	// Long documents and big diffs read better with the whole page; the thread comes back on collapse.
	wide: Schema.Boolean,
})
type SidePanelModel = typeof SidePanelModel.Type

// The tabs, and the one on screen: the tab you picked or the request asked for, else the preferred one, else the first
// document (unless it is only the prompt and there are changes to show).
const panelOf = (props: SidePanelProps, model: Pick<SidePanelModel, 'chosen' | 'seen'>) => {
	const documents = props.artifacts.filter(isListedArtifact)
	const artifacts = [...documents.filter((entry) => !isPromptArtifact(entry)), ...documents.filter(isPromptArtifact)]
	const git = canReview(props.task)
	const shows = (candidate: PanelTab | null): candidate is PanelTab =>
		candidate === 'review' || candidate === 'pr'
			? git
			: artifacts.some((artifact) => `artifact:${artifact.id}` === candidate)
	const first = artifacts[0]
	const documentTab: PanelTab | null = first && !(git && isPromptArtifact(first)) ? `artifact:${first.id}` : null
	const opening: PanelTab | null = documentTab ?? (git ? 'review' : null)
	const { requested } = props
	const chosen = requested && requested !== model.seen ? requested.tab : model.chosen
	const tab = [chosen, props.preferred].find(shows) ?? opening
	const artifact = artifacts.find((entry) => `artifact:${entry.id}` === tab)
	return { artifacts, git, tab, artifact }
}

type PanelHtml = Html.H<typeof SidePanelMessage.Type>

const Tab = (h: PanelHtml, input: { selected: boolean; tab: PanelTab; title?: string }) =>
	h.button
		.attrs({
			type: 'button',
			role: 'tab',
			'aria-selected': String(input.selected),
			tabindex: input.selected ? '0' : '-1',
			title: input.title,
		})
		.class(`tab${input.selected ? ' sel' : ''}`)
		.on('click', SidePanelMessage.ClickedTab({ tab: input.tab }))

/**
 * The task's side panel: its changes, each artifact it wrote, and its PR, as one tab strip. A task in a plain directory
 * has no changes or PR to show, so it gets documents only. The review reads the task's `TaskDiffProvider` and
 * `TaskDiffVisibilityStoreProvider`, and toasts go to the `UiProvider`: draw it under all three.
 *   SidePanel(h, { props: { task, preferred, requested, sessionId, artifacts }, onEmit: { RequestedClose: () => ... } })
 */
export const SidePanel = Html.component({
	name: 'SidePanel',
	props: SidePanelProps,
	model: SidePanelModel,
	message: SidePanelMessage,
	events: SidePanelEvents,
	restore: false,
	reads: {
		ui: UiProvider,
		taskDiff: { owner: TaskDiffProvider, optional: true },
		visibility: { owner: TaskDiffVisibilityStoreProvider, optional: true },
	},
}).make({
	init: ({ props }) => {
		const model = {
			pullRequest: { branch: null, isLoading: true, failed: false, retrying: false },
			systemDark: false,
			chosen: props.requested?.tab ?? null,
			seen: props.requested,
			wide: false,
		}
		return { ...model, reviewOpened: panelOf(props, model).tab === 'review' }
	},
	update: {
		ChangedPullRequest: ($, { pullRequest }) => $.evolve({ pullRequest }),
		ChangedSystemDark: ($, { systemDark }) => $.evolve({ systemDark }),
		ReachedReviewTab: ($) => $.evolve({ reviewOpened: true }),
		ClickedTab: ($, { tab }) => $.evolve({ chosen: tab, seen: $.props.requested }),
		ClickedWiden: ($) => $.evolve({ wide: (wide) => !wide }),
		ClickedClose: ($) => $.emit(SidePanelEvents.RequestedClose()),
		RequestedToastReview: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
		RequestedToastPullRequest: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make('task-pull-request', [props.task.id], ([taskId]) =>
			taskPullRequestStream(taskId).pipe(
				Stream.map((pullRequest) => SidePanelMessage.ChangedPullRequest({ pullRequest })),
			),
		),
		Subscription.make(
			'system-dark',
			systemDarkStream().pipe(Stream.map((systemDark) => SidePanelMessage.ChangedSystemDark({ systemDark }))),
		),
		panelOf(props, model).tab === 'review' && !model.reviewOpened
			? Subscription.make('review-opened', Stream.make(SidePanelMessage.ReachedReviewTab()))
			: null,
	],
	view: (h, model) => {
		const { task, requested, sessionId } = h.props
		const { artifacts, git, tab, artifact } = panelOf(h.props, model)
		const pr = model.pullRequest.branch?.pullRequest ?? null
		const { wide } = model
		const resource = h.reads.taskDiff
		const visibilityStore = h.reads.visibility
		const widenLabel = wide ? 'Show the thread' : 'Use the whole page'

		return h.section
			.class(wide ? 'panel wide' : 'panel')
			.attr('aria-label', 'Side panel')
			.children(
				h.div.class('tabs').children(
					h.div
						.class('tab-row')
						.attrs({ role: 'tablist', 'aria-label': 'Side panel tabs' })
						.onMount(RovingKeys())
						.children(
							git
								? Tab(h, { selected: tab === 'review', tab: 'review' })
										.key('review')
										.children(
											Icon(h, 'FileDiff', FileDiff, { class: 'i sm', strokeWidth: 1.6 }),
											'Review',
										)
								: null,
							...artifacts.map((entry) =>
								Tab(h, {
									selected: tab === `artifact:${entry.id}`,
									tab: `artifact:${entry.id}`,
									title: entry.file_name,
								})
									.key(`artifact:${entry.id}`)
									.children(
										isImageArtifact(entry)
											? Icon(h, 'Image', Image, { class: 'i sm', strokeWidth: 1.6 })
											: Icon(h, 'FileText', FileText, { class: 'i sm', strokeWidth: 1.6 }),
										artifactName(entry.file_name),
									),
							),
							git
								? Tab(h, { selected: tab === 'pr', tab: 'pr' })
										.key('pr')
										.children(
											Icon(h, 'GitPullRequest', GitPullRequest, {
												class: 'i sm',
												strokeWidth: 1.6,
											}),
											pr ? `PR #${pr.number}` : 'PR',
										)
								: null,
						),
					h.span.class('sp'),
					h.button
						.attrs({
							type: 'button',
							title: widenLabel,
							'aria-label': widenLabel,
							'aria-pressed': String(wide),
						})
						.class('iconbtn panel-widen')
						.on('click', SidePanelMessage.ClickedWiden())
						.children(
							wide
								? Icon(h, 'Minimize2', Minimize2, { class: 'i sm', strokeWidth: 1.6 })
								: Icon(h, 'Maximize2', Maximize2, { class: 'i sm', strokeWidth: 1.6 }),
						),
					h.button
						.attrs({
							type: 'button',
							title: `Close panel (${shortcutHint('panel')})`,
							'aria-label': 'Close panel',
						})
						.class('iconbtn')
						.on('click', SidePanelMessage.ClickedClose())
						.children(Icon(h, 'PanelRightClose', PanelRightClose, { class: 'i', strokeWidth: 1.6 })),
				),
				h.div
					.class('panel-body')
					.attr('role', 'tabpanel')
					.children(
						model.reviewOpened || tab === 'review'
							? h.div
									.key('review')
									.class('pane')
									.attr('hidden', tab === 'review' ? undefined : '')
									.children(
										resource && visibilityStore
											? ReviewPanel(h, {
													props: {
														task,
														sessionId,
														focus:
															requested?.tab === 'review' &&
															(requested.file || requested.comment)
																? requested
																: null,
														resource,
														visibilityStore,
														dark: isMinimalistDark(h.reads.ui.theme, model.systemDark),
													},
													onEmit: {
														RequestedToast: ({ text }) =>
															SidePanelMessage.RequestedToastReview({ text }),
													},
												})
											: null,
									)
							: null,
						tab === 'pr'
							? PullRequestPanel(h, {
									props: { taskId: task.id, sessionId },
									onEmit: {
										RequestedToast: ({ text }) =>
											SidePanelMessage.RequestedToastPullRequest({ text }),
									},
								})
							: null,
						artifact
							? ArtifactView(h, {
									task,
									artifact,
									sessionId,
									focus: requested?.tab === tab && requested.comment ? requested : undefined,
								})
							: null,
						tab === null
							? h.div.key('empty').class('empty pad').children('Documents the agent writes show up here.')
							: null,
					),
				wide ? null : ResizeHandle(h, { props: { pane: 'panel', edge: 'left' } }),
			)
	},
})

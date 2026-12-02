import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	ResizableGroupRoot,
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from '@humanlayer/ui/components/resizable.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { isMobileStream, readIsMobileNow } from '@humanlayer/ui/hooks/use-mobile.ui'
import { Effect, Schema, Stream } from 'effect'
import type { PanelImperativeHandle } from 'react-resizable-panels'
import z from 'zod/v4'

import { AppBreadcrumb } from '@/components/AppBreadcrumb.ui'
import { DeepLinkArtifactApplier } from '@/components/DeepLinkArtifactApplier.ui'
import { SessionDiffReviewSurface } from '@/components/diffs/SessionDiffReviewSurface.ui'
import { TaskDiffReviewWorkspace } from '@/components/diffs/TaskDiffReviewWorkspace.ui'
import { TaskDiffVisibilityStoreProvider } from '@/components/diffs/TaskDiffScope.ui'
import { SessionArtifactReconciler } from '@/components/session-detail/SessionArtifactReconciler.ui'
import { SessionConversationPanel } from '@/components/session-detail/SessionConversationPanel.ui'
import type { SessionDetailContextValue } from '@/components/session-detail/SessionDetailProvider.ui'
import {
	Fragment,
	makeOutbox,
	type Outbox,
	outboxStream,
	SessionDetailContextProvider,
	SessionDetailProvider,
	SessionDiffContextProvider,
} from '@/components/session-detail/SessionDetailProvider.ui'
import { SessionFocusSync } from '@/components/session-detail/SessionFocusSync.ui'
import { SessionOverlays } from '@/components/session-detail/SessionOverlays.ui'
import { SessionPromptArea } from '@/components/session-detail/SessionPromptArea.ui'
import { SESSION_SIDEBAR_PANEL_CONFIG, SessionSidebarPanel } from '@/components/session-detail/SessionSidebarPanel.ui'
import { WiredSessionMainColumn } from '@/components/session-detail/WiredSessionMainColumn.ui'
import {
	ActiveHotkeyScope,
	DiffDeepLinkPresentationApplier,
	makeSidebarPanelHandle,
	noPanelCommands,
	type PanelCommands,
	PanelRequest,
	queuePanelCommand,
	type SidebarPanelHandle,
	settlePanelCommand,
} from '@/components/task-detail/DesktopTaskDetailPage.ui'
import { WiredFirstSessionHotkeysGuide } from '@/components/WiredFirstSessionHotkeysGuide.ui'
import { WiredPhaseTipModal } from '@/components/WiredPhaseTipModal.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { pathParamStream, readRouter, routerStateStream } from '@/effect-ui/router.ui'
import type { TaskDiffDeepLinkTarget } from '@/hooks/diffs/useTaskDiffDeepLinkTarget'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { SessionUiStoreSchema, sessionUiStream } from '@/hooks/stores/sessionUiStore.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useTaskDiffReviewStore } from '@/hooks/stores/taskDiffReviewStore'
import { TaskDiffVisibilityStoreSchema } from '@/hooks/stores/taskDiffVisibilityStore.ui'
import { minimalistLayoutOf, minimalistLayoutStream } from '@/hooks/use-minimalist-layout.ui'
import { openInNativeApp, planDeepLinkHandoff } from '@/hooks/useDeepLinkHandoff.ui'
import { optionalBooleanSearchParam } from '@/lib/search-params'
import { MinimalistSessionPage } from '@/minimalist/components/SessionPage.ui'
import { WiredMobileSessionDetailPage } from '@/mobile/pages/wired/WiredMobileSessionDetailPage.ui'

export const sessionDetailSearchSchema = z.object({
	from: z.enum(['archive-sessions', 'archive-tasks']).optional(),
	artifactId: z.string().optional(),
	commentId: z.string().optional(),
	/** V2 comment deep link: one-shot reveal of a root/reply ID (with artifactId). */
	comment: z.string().optional(),
	diffFileId: z.string().optional(),
	diffCommentId: z.string().optional(),
	diffPresentation: z.enum(['sidebar', 'primary', 'fullscreen']).optional(),
	headingId: z.string().optional(),
	fullscreen: optionalBooleanSearchParam,
	deep: z.boolean().optional(),
})

type SessionDetailSearch = z.infer<typeof sessionDetailSearchSchema>

// The route's `validateSearch` result: a search the schema rejects reads as empty.
const searchOf = (raw: Readonly<Record<string, unknown>>): SessionDetailSearch => {
	const parsed = sessionDetailSearchSchema.safeParse(raw)
	return parsed.success ? parsed.data : {}
}

// SAFETY: the router parses search params into an object, as `Route.useSearch()` assumed.
const rawSearchOf = (search: unknown) => search as Readonly<Record<string, unknown>>

const searchNow = (): SessionDetailSearch => searchOf(rawSearchOf(readRouter().state.location.search))

const sessionIdNow = (): string | null => {
	// SAFETY: route params are strings.
	const params = readRouter().state.matches.at(-1)?.params as Readonly<Record<string, string>> | undefined
	return params?.sessionId ?? null
}

const userIdNow = (): string | null => (hasBridge(AuthBridge) ? (readBridge(AuthBridge).user?.id ?? null) : null)

const OpenInNativeApp = Command.make(
	'app/session-detail/OpenInNativeApp',
	{ args: { target: Schema.String } },
	({ target }) => openInNativeApp(target).pipe(Effect.as(Component.noop)),
)

// What `useSessionDetail()` and its siblings gave, run by a Command: the callbacks of the provider's value.
const RunLayoutAction = Command.make(
	'app/session-detail/RunLayoutAction',
	{ args: { run: opaque<() => void>() } },
	({ run }) =>
		Effect.sync(() => {
			run()
			return Component.noop
		}),
)

// -- The layout --------------------------------------------------------------------------------------------------------

const SessionDetailLayoutProps = Schema.Struct({
	detail: opaque<SessionDetailContextValue>(),
	sessionUiStore: SessionUiStoreSchema,
	taskDiffReview: Schema.NullOr(opaque<TaskDiffReviewModel>()),
	visibilityStore: Schema.NullOr(TaskDiffVisibilityStoreSchema),
	search: opaque<SessionDetailSearch>(),
})

const LayoutMessage = UiSchema.TaggedEnum({
	ChangedDiffFullscreenOpen: { open: Schema.Boolean },
	ChangedTerminalOpen: { open: Schema.Boolean },
	RequestedPanelRequest: { request: PanelRequest },
	ResizedSidebarPanel: { asPercentage: Schema.Number, collapsed: Schema.Boolean },
	HandledPanelCommand: { token: Schema.String },
	AppliedDiffDeepLink: { target: opaque<Exclude<TaskDiffDeepLinkTarget, { status: 'pending' }>>() },
	AppliedArtifactDeepLink: {
		artifactId: Schema.String,
		commentId: Schema.optional(Schema.String),
		fullscreen: Schema.optional(Schema.Boolean),
	},
	ToggledTerminal: {},
	ClickedScrollToPendingApproval: {},
	ClickedScrollToNextStep: {},
	RequestedSendNow: { id: Schema.String },
	RequestedCloseTerminal: {},
	RequestedOpenTerminal: {},
	RequestedCloseDiffReview: {},
	RequestedFullscreenDiffReview: {},
	RequestedToggleRightSidebar: {},
})
const Msg = LayoutMessage

const LayoutModel = Schema.Struct({
	diffFullscreenOpen: Schema.Boolean,
	isTerminalOpen: Schema.Boolean,
	panelCommands: opaque<PanelCommands>(),
	collapsed: opaque<{ current: boolean }>(),
	handle: opaque<SidebarPanelHandle>(),
	outbox: opaque<Outbox<typeof LayoutMessage.Type>>(),
})

const diffApplicationKeyOf = (target: Exclude<TaskDiffDeepLinkTarget, { status: 'pending' }>): string =>
	`${target.presentation}:${target.requestedFileId ?? ''}:${
		target.status === 'ready' ? (target.rootCommentId ?? '') : (target.requestedCommentId ?? '')
	}`

// Pure layout: every panel pulls its own state from the session detail. It is the page's `SessionDetailLayout`, split from
// the reader below because its Subscriptions need the session UI store, which only the reader can see.
const SessionDetailLayoutContent = Html.component({
	name: 'SessionDetailLayoutContent',
	props: SessionDetailLayoutProps,
	model: LayoutModel,
	message: LayoutMessage,
	restore: false,
}).make({
	init: ($) => {
		const outbox = makeOutbox<typeof LayoutMessage.Type>()
		const collapsed = { current: $.props.detail.artifactPanel.isSidebarCollapsed }
		return {
			diffFullscreenOpen: useTaskDiffReviewStore.getState().fullscreenDialogOpen,
			isTerminalOpen: $.props.sessionUiStore.getState().isTerminalOpen,
			panelCommands: noPanelCommands,
			collapsed,
			handle: makeSidebarPanelHandle({
				collapsed,
				request: (request) => {
					outbox.send?.(Msg.RequestedPanelRequest({ request }))
				},
			}),
			outbox,
		}
	},
	update: {
		ChangedDiffFullscreenOpen: ($, { open }) => $.evolve({ diffFullscreenOpen: open }),
		ChangedTerminalOpen: ($, { open }) => $.evolve({ isTerminalOpen: open }),
		RequestedPanelRequest: ($, { request }) =>
			$.evolve({ panelCommands: (queue) => queuePanelCommand(queue, 'sidebar', request) }),
		ResizedSidebarPanel: ($, { asPercentage, collapsed }) => {
			const { artifactPanel } = $.props.detail
			const { collapsed: cell } = $.model
			return $.run(
				RunLayoutAction.make({
					run: () => {
						cell.current = collapsed
						artifactPanel.handleRightSidebarResize(asPercentage)
					},
				}),
			)
		},
		HandledPanelCommand: ($, { token }) => $.evolve({ panelCommands: (queue) => settlePanelCommand(queue, token) }),
		AppliedDiffDeepLink: ($, { target }) => {
			const review = $.props.taskDiffReview
			if (review === null) {
				return $.model
			}
			const { artifactPanel } = $.props.detail
			const fileId = target.status === 'ready' || target.status === 'missing-file' ? target.fileId : undefined
			return $.run(
				RunLayoutAction.make({
					run: () => {
						if (target.presentation === 'primary') {
							review.openIn('primary', fileId ?? undefined)
						} else if (target.presentation === 'sidebar') {
							review.openSidebar(fileId ?? undefined)
							artifactPanel.handleSidebarTabChange('diffs')
							artifactPanel.sidebarPanelRef.current?.expand()
						} else {
							review.openSidebar(fileId ?? undefined)
							review.openFullscreen()
						}
					},
				}),
			)
		},
		AppliedArtifactDeepLink: ($, { artifactId, commentId, fullscreen }) =>
			$.run(
				RunLayoutAction.make({
					run: () => $.props.detail.artifactPanel.applyDeepLinkArtifact(artifactId, commentId, fullscreen),
				}),
			),
		ToggledTerminal: ($) =>
			$.run(RunLayoutAction.make({ run: () => $.props.sessionUiStore.getState().toggleTaskTerminal() })),
		ClickedScrollToPendingApproval: ($) =>
			$.run(RunLayoutAction.make({ run: () => $.props.detail.nextStep.handleScrollToPendingApproval() })),
		ClickedScrollToNextStep: ($) =>
			$.run(RunLayoutAction.make({ run: () => $.props.detail.nextStep.handleScrollToNextStep() })),
		RequestedSendNow: ($, { id }) =>
			$.run(RunLayoutAction.make({ run: () => $.props.detail.sendControls.handleSendNow(id) })),
		RequestedCloseTerminal: ($) =>
			$.run(RunLayoutAction.make({ run: () => $.props.sessionUiStore.getState().setIsTerminalOpen(false) })),
		RequestedOpenTerminal: ($) =>
			$.run(RunLayoutAction.make({ run: () => $.props.sessionUiStore.getState().setIsTerminalOpen(true) })),
		RequestedCloseDiffReview: ($) => {
			const review = $.props.taskDiffReview
			return review === null ? $.model : $.run(RunLayoutAction.make({ run: () => review.closePrimary() }))
		},
		RequestedFullscreenDiffReview: ($) => {
			const review = $.props.taskDiffReview
			return review === null ? $.model : $.run(RunLayoutAction.make({ run: () => review.openFullscreen() }))
		},
		RequestedToggleRightSidebar: ($) =>
			$.run(RunLayoutAction.make({ run: () => $.props.detail.artifactPanel.expandSidebar() })),
	},
	subscriptions: ({ props, model }) => [
		Subscription.make('outbox', outboxStream(model.outbox)),
		// The resizable panel's `panelRef`: the provider's callbacks drive the sidebar through it.
		Subscription.make('sidebar-panel-ref', [props.detail.sessionId], () =>
			heldStream({
				hold: () => {
					// SAFETY: the provider's artifact panel calls only `isCollapsed`, `expand`, `resize` and `collapse` of the panel.
					props.detail.artifactPanel.sidebarPanelRef.current = model.handle as PanelImperativeHandle
					return () => {
						props.detail.artifactPanel.sidebarPanelRef.current = null
					}
				},
			}),
		),
		Subscription.make(
			'diff-fullscreen-open',
			zustandStream(useTaskDiffReviewStore, (state) => state.fullscreenDialogOpen).pipe(
				Stream.map((open) => Msg.ChangedDiffFullscreenOpen({ open })),
			),
		),
		Subscription.make('terminal-open', [props.detail.sessionId], () =>
			sessionUiStream(props.sessionUiStore, (state) => state.isTerminalOpen).pipe(
				Stream.map((open) => Msg.ChangedTerminalOpen({ open })),
			),
		),
	],
	view: (h, model) => {
		const { detail, sessionUiStore, taskDiffReview, visibilityStore, search } = h.props
		const { sessionId, artifactPanel, session } = detail
		const { artifactId: searchArtifactId, commentId: searchCommentId, fullscreen: searchFullscreen } = search
		const pendingFullscreenArtifactId = searchFullscreen ? searchArtifactId : undefined
		const deepLinkTarget = taskDiffReview?.deepLinkTarget
		const resolvedTarget = deepLinkTarget && deepLinkTarget.status !== 'pending' ? deepLinkTarget : null
		const reviewSurface =
			taskDiffReview !== null && visibilityStore !== null ? { review: taskDiffReview, visibilityStore } : null

		const mainColumnHead = [
			// The breadcrumb lives inside the main column (not the app shell) so the right sidebar can run the full window height.
			AppBreadcrumb(h, {
				props: { rightSidebarOpen: !artifactPanel.isSidebarCollapsed, canToggleRightSidebar: true },
				onEmit: { RequestedToggleRightSidebar: () => Msg.RequestedToggleRightSidebar() },
			}),
			reviewSurface !== null &&
				ActiveHotkeyScope(h, {
					key: 'session-diff-review-scope',
					props: {
						scope: HOTKEY_SCOPES.SESSION_DIFF_REVIEW,
						isActive: reviewSurface.review.mode === 'diff',
						rootScopeDisabled: true,
						componentName: 'SessionDiffReview',
					},
				}),
		]
		const mainColumnCenter =
			reviewSurface !== null
				? SessionDiffReviewSurface({
						mode: reviewSurface.review.mode,
						conversation: SessionConversationPanel(h, {
							props: { sessionDetail: detail, taskDiffReview: reviewSurface.review },
							onEmit: sessionConversationEmit,
						}),
						diff: TaskDiffReviewWorkspace(h, {
							props: {
								model: reviewSurface.review,
								visibilityStore: reviewSurface.visibilityStore,
								deliveryTarget: { kind: 'session', sessionId },
							},
							onEmit: {
								RequestedClose: () => Msg.RequestedCloseDiffReview(),
								RequestedToggleFullscreen: () => Msg.RequestedFullscreenDiffReview(),
							},
						}),
						prompt: Fragment(h, {
							key: 'prompt',
							props: {},
							slots: {
								children: SessionPromptArea(h, {
									detail,
									sessionUiStore,
									isConversationAbove: reviewSurface.review.mode !== 'diff',
									onSendNow: (id) => Msg.RequestedSendNow({ id }),
								}),
							},
						}),
					})
				: [
						SessionConversationPanel(h, {
							props: { sessionDetail: detail, taskDiffReview: null },
							onEmit: sessionConversationEmit,
						}),
						...SessionPromptArea(h, {
							detail,
							sessionUiStore,
							onSendNow: (id) => Msg.RequestedSendNow({ id }),
						}),
					]
		const mainColumnChildren = [...mainColumnHead, ...mainColumnCenter]

		return Fragment(h, {
			key: 'layout',
			props: {},
			slots: {
				children: [
					ActiveHotkeyScope(h, {
						key: 'session-detail-scope',
						props: {
							scope: HOTKEY_SCOPES.SESSION_DETAIL,
							isActive: taskDiffReview?.activePresentation !== 'fullscreen',
							componentName: 'SessionDetailPage',
						},
					}),
					SessionArtifactReconciler(h, {
						key: sessionId,
						props: {
							deepLinkArtifactId: searchArtifactId,
							sidebarTab: artifactPanel.sidebarTab,
							savedArtifactId: artifactPanel.savedArtifactId,
						},
					}),
					WiredFirstSessionHotkeysGuide(h, { props: {} }),
					resolvedTarget !== null &&
						DiffDeepLinkPresentationApplier(h, {
							key: diffApplicationKeyOf(resolvedTarget),
							props: { target: resolvedTarget },
							onEmit: { Applied: ({ target }) => Msg.AppliedDiffDeepLink({ target }) },
						}),
					searchArtifactId !== undefined &&
						DeepLinkArtifactApplier(h, {
							key: `${searchArtifactId}:${searchCommentId ?? ''}:${searchFullscreen ?? false}`,
							props: {
								artifactId: searchArtifactId,
								commentId: searchCommentId,
								fullscreen: searchFullscreen,
							},
							onEmit: {
								Applied: ({ artifactId, commentId, fullscreen }) =>
									Msg.AppliedArtifactDeepLink({ artifactId, commentId, fullscreen }),
							},
						}),
					h.div.class('flex h-full min-h-0 flex-col overflow-hidden').children(
						ResizablePanelGroup(h, {
							props: {
								orientation: 'horizontal',
								disabled: model.diffFullscreenOpen,
								defaultLayout: artifactPanel.rightSidebarDefaultLayout,
								panels: [{ id: 'main', defaultSize: '80%' }, SESSION_SIDEBAR_PANEL_CONFIG],
								command: model.panelCommands.pending[0],
							},
							onEmit: {
								ChangedLayout: () => undefined,
								SettledLayout: () => undefined,
								ResizedPanel: ({ panel, asPercentage, collapsed }) =>
									panel === 'sidebar'
										? Msg.ResizedSidebarPanel({ asPercentage, collapsed })
										: undefined,
								HandledCommand: ({ token }) => Msg.HandledPanelCommand({ token }),
							},
							view: (group) =>
								ResizableGroupRoot(h, group, {
									class: 'h-auto min-h-0 flex-1 overflow-hidden',
								}).children(
									// Left column: Conversation + Input + Terminal
									ResizablePanel(h, group, { id: 'main' }).children(
										WiredSessionMainColumn(h, {
											props: {
												sessionId,
												taskId: session.task_id,
												canManageSession: detail.canManageSession,
												isColocated: detail.host.isColocated,
												terminalWorkingDirectory: detail.autoAdvance.terminalWorkingDirectory,
												isTerminalOpen: model.isTerminalOpen,
											},
											onEmit: {
												RequestedCloseTerminal: () => Msg.RequestedCloseTerminal(),
												RequestedOpenTerminal: () => Msg.RequestedOpenTerminal(),
											},
											slots: { children: mainColumnChildren },
										}),
									),
									ResizableHandle(h, group, { after: 'main', withHandle: true }),
									// Right column: Sidebar with nested artifact viewer
									ResizablePanel(h, group, { id: 'sidebar' }).children(
										SessionSidebarPanel(h, {
											props: {
												pendingFullscreenArtifactId,
												detail,
												taskDiffReview,
												visibilityStore,
											},
										}),
									),
								),
						}),
						SessionOverlays(h, {
							props: { sessionDetail: detail, taskDiffReview, pendingFullscreenArtifactId },
						}),
					),
				],
			},
		})
	},
})

const sessionConversationEmit = {
	RequestedToggleTerminal: () => Msg.ToggledTerminal(),
	RequestedScrollToPendingApproval: () => Msg.ClickedScrollToPendingApproval(),
	RequestedScrollToNextStep: () => Msg.ClickedScrollToNextStep(),
}

// `useSessionDetail()`, `useOptionalSessionDiff()` and the session's visibility store, as the layout's props.
const SessionDetailLayout = Html.component({
	name: 'SessionDetailLayout',
	props: Schema.Struct({ search: opaque<SessionDetailSearch>() }),
	model: Schema.Null,
	message: Schema.Never,
	reads: {
		sessionDetail: SessionDetailContextProvider,
		sessionDiff: { owner: SessionDiffContextProvider, optional: true },
		visibility: { owner: TaskDiffVisibilityStoreProvider, optional: true },
	},
	restore: false,
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) => {
		const { detail, sessionUiStore } = h.reads.sessionDetail
		return SessionDetailLayoutContent(h, {
			props: {
				detail,
				sessionUiStore,
				taskDiffReview: h.reads.sessionDiff ?? null,
				visibilityStore: h.reads.visibility ?? null,
				search: h.props.search,
			},
		})
	},
})

// `useSessionDetail()` for the phase tip: the tip reads the session and its events.
const SessionPhaseTipModal = Html.component({
	name: 'SessionPhaseTipModal',
	props: Schema.Struct({}),
	model: Schema.Null,
	message: Schema.Never,
	reads: { sessionDetail: SessionDetailContextProvider },
	restore: false,
}).make({
	init: () => null,
	update: ($) => $.model,
	view: (h) => {
		const { session, conversation } = h.reads.sessionDetail.detail
		return WiredPhaseTipModal(h, { props: { session, events: conversation.events } })
	},
})

// -- The page ------------------------------------------------------------------------------------------------------------------

const StandardSessionDetailPageMessage = UiSchema.TaggedEnum({
	ChangedIsMobile: { isMobile: Schema.Boolean },
	ReachedDeepLinkInputs: {
		path: Schema.String,
		deep: Schema.UndefinedOr(Schema.Boolean),
		rawSearch: Schema.String,
		userId: Schema.NullOr(Schema.String),
	},
	ChangedUserId: { userId: Schema.NullOr(Schema.String) },
})

const StandardSessionDetailPage = Html.component({
	name: 'StandardSessionDetailPage',
	props: Schema.Struct({ sessionId: Schema.String, search: opaque<SessionDetailSearch>() }),
	model: Schema.Struct({
		isMobile: Schema.Boolean,
		userId: Schema.NullOr(Schema.String),
		// The hook's `attemptedTargetRef`.
		attemptedTarget: Schema.NullOr(Schema.String),
	}),
	message: StandardSessionDetailPageMessage,
	restore: false,
}).make({
	init: () => ({ isMobile: readIsMobileNow(), userId: userIdNow(), attemptedTarget: null }),
	update: {
		ChangedIsMobile: ($, { isMobile }) => $.evolve({ isMobile }),
		ChangedUserId: ($, { userId }) => $.evolve({ userId }),
		// `useDeepLinkHandoff(path, deep)`: once per target, while a user is signed in.
		ReachedDeepLinkInputs: ($, { path, deep, rawSearch, userId }) => {
			const target = planDeepLinkHandoff({
				path,
				deep,
				rawSearch,
				userId,
				attemptedTarget: $.model.attemptedTarget,
			})
			return target === null
				? $.model
				: $.evolve({ attemptedTarget: target }).run(OpenInNativeApp.make({ target }))
		},
	},
	subscriptions: ({ props, model }) => [
		Subscription.make(
			'is-mobile',
			isMobileStream().pipe(
				Stream.map((isMobile) => StandardSessionDetailPageMessage.ChangedIsMobile({ isMobile })),
			),
		),
		Subscription.make(
			'user-id',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ user }) => user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => StandardSessionDetailPageMessage.ChangedUserId({ userId })),
			),
		),
		// The hook's effect: it ran again when the path, `deep`, the raw query string or the user changed.
		Subscription.make(
			'deep-link-handoff',
			[`nav/sessions/${props.sessionId}`, props.search.deep ?? null, window.location.search, model.userId],
			([path, deep, rawSearch, userId]) =>
				Stream.succeed(
					StandardSessionDetailPageMessage.ReachedDeepLinkInputs({
						path,
						deep: deep ?? undefined,
						rawSearch,
						userId,
					}),
				),
		),
	],
	view: (h, model) => {
		const { sessionId, search } = h.props
		if (model.isMobile) {
			return WiredMobileSessionDetailPage(h, { props: { sessionId } })
		}
		return Fragment(h, {
			key: 'standard',
			props: {},
			slots: {
				children: [
					// Siblings must not share a key; both remount per session via distinct keys.
					SessionFocusSync(h, { key: `focus-${sessionId}`, props: { sessionId } }),
					SessionDetailProvider(h, {
						key: sessionId,
						props: {
							sessionId,
							searchDiff: {
								diffFileId: search.diffFileId ?? null,
								diffCommentId: search.diffCommentId ?? null,
								diffPresentation: search.diffPresentation ?? null,
							},
						},
						slots: {
							children: [
								SessionDetailLayout(h, { key: 'layout', props: { search } }),
								SessionPhaseTipModal(h, { key: 'phase-tip', props: {} }),
							],
						},
					}),
				],
			},
		})
	},
})

const SessionDetailPageMessage = UiSchema.TaggedEnum({
	ChangedMinimalistLayout: { minimalist: Schema.Boolean },
	ChangedSessionId: { sessionId: Schema.NullOr(Schema.String) },
	ChangedSearch: { search: opaque<SessionDetailSearch>() },
})

// The page of `/_app/sessions/$sessionId`: the minimalist session page, or the session detail of the standard layout (the
// mobile page on a narrow screen). Draw it as `SessionDetailPage(h, { props: {} })` where the router bridge is published,
// under a `UiProvider` in the minimalist layout.
export const SessionDetailPage = Html.component({
	name: 'SessionDetailPage',
	props: Schema.Struct({}),
	model: Schema.Struct({
		minimalist: Schema.Boolean,
		sessionId: Schema.NullOr(Schema.String),
		search: opaque<SessionDetailSearch>(),
	}),
	message: SessionDetailPageMessage,
	restore: false,
}).make({
	init: () => ({
		minimalist: minimalistLayoutOf(useSettingsStore.getState().minimalistUiEnabled, readRouter().state.location),
		sessionId: sessionIdNow(),
		search: searchNow(),
	}),
	update: {
		ChangedMinimalistLayout: ($, { minimalist }) => $.evolve({ minimalist }),
		ChangedSessionId: ($, { sessionId }) => $.evolve({ sessionId }),
		ChangedSearch: ($, { search }) => $.evolve({ search }),
	},
	subscriptions: () => [
		Subscription.make(
			'minimalist',
			minimalistLayoutStream().pipe(
				Stream.map((minimalist) => SessionDetailPageMessage.ChangedMinimalistLayout({ minimalist })),
			),
		),
		Subscription.make(
			'session-id',
			pathParamStream('sessionId').pipe(
				Stream.map((sessionId) => SessionDetailPageMessage.ChangedSessionId({ sessionId: sessionId ?? null })),
			),
		),
		Subscription.make(
			'search',
			routerStateStream((state) => rawSearchOf(state.location.search)).pipe(
				Stream.map((raw) => SessionDetailPageMessage.ChangedSearch({ search: searchOf(raw) })),
			),
		),
	],
	view: (h, { minimalist, sessionId, search }) => {
		if (sessionId === null) {
			return h.text('')
		}
		if (minimalist) {
			return MinimalistSessionPage(h, { key: sessionId, props: { sessionId } })
		}
		return StandardSessionDetailPage(h, { props: { sessionId, search } })
	},
})

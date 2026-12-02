import { Command, Component, Mount, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { ArtifactComment } from '@humanlayer/db/tables/artifact-comments'
import type { Task } from '@humanlayer/db/tables/tasks'
import type { AnchorV2 } from '@humanlayer/ui/artifact-viewer-v2'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { draftSessionStorageKeys } from '@humanlayer/ui/lib/draft-session-storage-keys'
import { eq } from '@tanstack/db'
import { Effect, Queue, Schema, Stream } from 'effect'
import { ChevronDown, ChevronUp, Copy, History, ListTree, MessageSquarePlus } from 'lucide'
import { toast } from 'sonner'

import { noLiveQueryRead, syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { hrefOf, navigate } from '@/effect-ui/router.ui'
import { artifactDownloadUrlQueryOptions } from '@/hooks/live-queries/artifact-download-url-query'
import { artifactContentStream } from '@/hooks/live-queries/useArtifactContent.ui'
import {
	htmlArtifactDocumentEnabled,
	htmlArtifactDocumentStream,
} from '@/hooks/live-queries/useHtmlArtifactDocument.ui'
import type { TaskArtifact } from '@/hooks/live-queries/useTaskArtifacts.ui'
import { type OrgMembersState, orgMembersStream } from '@/hooks/useOrgMembers.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'
import { ArtifactShare } from '@/minimalist/components/ArtifactShare.ui'
import {
	ClearCommentDraft,
	CommentBox,
	type DocContext,
	ResolvedThreads,
	ThreadCard,
	UNSAVED_COMMENT,
} from '@/minimalist/components/DocThread.ui'
import { Menu, MenuItem } from '@/minimalist/components/Menu.ui'
import { Prose } from '@/minimalist/components/Prose.ui'
import { commentsMessage, documentThreads, isClosedComment, threadOf } from '@/minimalist/lib/artifact-comments'
import {
	artifactName,
	body,
	docKind,
	type Heading,
	headingsOf,
	isHtmlArtifact,
	isImageArtifact,
	plainText,
	splitBlocks,
} from '@/minimalist/lib/artifacts'
import { documentDraftTargetKey, read, write } from '@/minimalist/lib/comment-drafts.shared'
import { markSpans } from '@/minimalist/lib/comment-marks'
import { sessionOf, sessionStream } from '@/minimalist/lib/data.ui'
import {
	anchorSpan,
	type DocBlock,
	docBlocks,
	type DocPoint,
	rangeAnchor,
	topBlockAnchor,
} from '@/minimalist/lib/doc-anchors'
import { type DocChanges, diffBlocks } from '@/minimalist/lib/doc-diff'
import { docHistoryBase, docVersionsStream, docVersionStream } from '@/minimalist/lib/doc-history.ui'
import { type DocSelection, readSelection } from '@/minimalist/lib/doc-selection'
import { formatAgo, plural, toMs } from '@/minimalist/lib/format'
import { askAgentEffect } from '@/minimalist/lib/send.ui'
import { sessionName } from '@/minimalist/lib/session-name'
import { isBusy } from '@/minimalist/lib/status'
import type { PanelFocus } from '@/minimalist/lib/thread-panel.ui'
import { UiProvider, UiStateMessage } from '@/minimalist/lib/ui-state.ui'
import { copyText } from '@/minimalist/lib/use-copy.ui'
import {
	commentAuthorOf,
	createDocComment,
	docCommentScopeOf,
	resolveSentDocComments,
} from '@/minimalist/lib/use-doc-comments.ui'

/** Where you were in each document, so leaving for another tab and coming back keeps your place. */
export const readingAt = new Map<string, number>()

/**
 * A comment being written: the block it will sit under, what it anchors to, and the words you picked.
 * It is kept in sessionStorage with its text, so the box opens again after a reload or a route change.
 */
export type Draft = { block: number; anchor: AnchorV2; quote: string | null }

/** Text you selected, and where its Comment button floats in the document. */
export type Picked = { selection: DocSelection; x: number; y: number }

/** "Changes since v3 · 2 added, 1 reworded", or why there is nothing to show yet. */
export function changesSummary(versionNumber: number, changes: DocChanges | null, failed: boolean): string {
	const since = `Changes since v${versionNumber}`
	if (failed) return `${since} could not load`
	if (!changes) return `${since}…`
	const { added, changed, removed } = changes.counts
	const parts = [
		added ? `${added} added` : '',
		changed ? `${changed} reworded` : '',
		removed ? `${removed} removed` : '',
	].filter(Boolean)
	return `${since} · ${parts.length > 0 ? parts.join(', ') : 'only spacing changed'}`
}

export function jumpTo(scope: string, index: number) {
	document.getElementById(`${scope}-${index}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
}

const DOWNLOAD_URL_STALE_TIME_MS = 4 * 60 * 60 * 1000

const silent = () => Component.noop

const NO_USER: UserInfoState = {
	dbOrganizationId: undefined,
	userId: undefined,
	commitTrackingEnabled: false,
	prTrackingEnabled: false,
	isLoading: true,
}

const NO_MEMBERS: OrgMembersState = { membersMap: new Map(), isLoading: true }

type Span = { start: DocPoint; end: DocPoint }

type ContentRead = Stream.Success<ReturnType<typeof artifactContentStream>>
type SessionRead = Stream.Success<ReturnType<typeof sessionStream>>
type VersionsRead = Stream.Success<ReturnType<typeof docVersionsStream>>
type VersionRead = Stream.Success<ReturnType<typeof docVersionStream>>

const downloadStream = (id: string, lastUpdated: string | null, enabled: boolean) =>
	apiQueryStream((api) => ({
		...artifactDownloadUrlQueryOptions(api.queryClient, { id, last_updated_at: BigInt(lastUpdated ?? '0') }),
		enabled,
		staleTime: DOWNLOAD_URL_STALE_TIME_MS,
		retry: false,
	}))

type DownloadRead = Stream.Success<ReturnType<typeof downloadStream>>

const commentsStream = (artifactId: string) =>
	syncLiveQueryStream((q, { artifactCommentsCollection: comments }) =>
		q.from({ comments }).where(({ comments }) => eq(comments.artifact_id, artifactId)),
	)

type CommentsRead = Stream.Success<ReturnType<typeof commentsStream>>

// -- Image -------------------------------------------------------------------------------------------------------------

const ImageViewMessage = UiSchema.TaggedEnum({ ChangedDownload: { read: opaque<DownloadRead>() } })

/**
 * An image artifact, fetched through the same signed download link the standard viewer uses. The `children` slot ends
 * the header row.
 */
const ImageView = Html.component({
	name: 'MinimalistImageArtifact',
	props: Schema.Struct({ artifact: opaque<TaskArtifact>() }),
	model: Schema.Struct({ download: Schema.NullOr(opaque<DownloadRead>()) }),
	message: ImageViewMessage,
	events: UiSchema.TaggedEnum({}),
	slots: ['children'],
	restore: false,
}).make({
	init: () => ({ download: null }),
	update: { ChangedDownload: ($, { read: download }) => $.evolve({ download }) },
	subscriptions: ({ props }) => [
		Subscription.make(
			'download-url',
			[props.artifact.id, props.artifact.last_updated_at?.toString() ?? null],
			([id, lastUpdated]) =>
				downloadStream(id, lastUpdated, true).pipe(
					Stream.map((read) => ImageViewMessage.ChangedDownload({ read })),
				),
		),
	],
	view: (h, { download }) => {
		const { artifact } = h.props
		const data = download?.data
		const name = artifactName(artifact.file_name)
		// The wrapper is `display: contents`: React drew the header and the document as two siblings, and a component's view is one node.
		return h.div.style({ display: 'contents' }).children(
			h.div
				.key('phead')
				.class('phead')
				.children(
					h.span.class('title ell').children(name),
					h.span.class('sp'),
					data?.downloadUrl
						? h.a
								.attrs({ href: data.downloadUrl, target: '_blank', rel: 'noreferrer' })
								.class('btn ghost sm')
								.children('Open original')
						: null,
					h.slots.children,
				),
			h.div
				.key('doc')
				.class('doc image-artifact')
				.children(
					download?.isLoading ? h.div.class('boot-mark') : null,
					download?.isError
						? h.div.class('empty pad').children('Could not load this image. Reload the page to try again.')
						: null,
					data?.downloadUrl ? h.img.attrs({ src: data.downloadUrl, alt: name }) : null,
				),
		)
	},
})

// -- Web page ----------------------------------------------------------------------------------------------------------

const HtmlViewMessage = UiSchema.TaggedEnum({
	ChangedContent: { read: opaque<ContentRead>() },
	ChangedDownload: { read: opaque<DownloadRead>() },
	ChangedDocument: { read: opaque<Stream.Success<ReturnType<typeof htmlArtifactDocumentStream>>>() },
})

/**
 * A web page the agent saved, run in a sandboxed frame as the standard viewer runs it. A page stored as a file loads
 * from its signed link, with links to the task's other files pointed at theirs; one stored as text loads from that
 * text. The `children` slot ends the header row.
 */
const HtmlView = Html.component({
	name: 'MinimalistHtmlArtifact',
	props: Schema.Struct({ artifact: opaque<TaskArtifact>() }),
	model: Schema.Struct({
		content: Schema.NullOr(opaque<ContentRead>()),
		download: Schema.NullOr(opaque<DownloadRead>()),
		document: Schema.NullOr(opaque<Stream.Success<ReturnType<typeof htmlArtifactDocumentStream>>>()),
	}),
	message: HtmlViewMessage,
	events: UiSchema.TaggedEnum({}),
	slots: ['children'],
	restore: false,
}).make({
	init: () => ({ content: null, download: null, document: null }),
	update: {
		ChangedContent: ($, { read: content }) => $.evolve({ content }),
		ChangedDownload: ($, { read: download }) => $.evolve({ download }),
		ChangedDocument: ($, { read: document }) => $.evolve({ document }),
	},
	subscriptions: ({ props, model }) => {
		const { artifact } = props
		const stored = model.content?.artifact
		const inS3 = stored?.storage_type === 's3'
		const lastUpdated = artifact.last_updated_at?.toString() ?? null
		const imageUrl = model.download?.data?.downloadUrl ?? null
		return [
			Subscription.make('content', [artifact.id], ([id]) =>
				artifactContentStream(id).pipe(Stream.map((read) => HtmlViewMessage.ChangedContent({ read }))),
			),
			Subscription.make('download-url', [artifact.id, lastUpdated, inS3], ([id, updated, enabled]) =>
				downloadStream(id, updated, enabled).pipe(
					Stream.map((read) => HtmlViewMessage.ChangedDownload({ read })),
				),
			),
			Subscription.make(
				'document',
				[artifact.id, artifact.file_name, imageUrl, stored?.storage_type ?? null, lastUpdated],
				([artifactId, fileName, url, storageType, iframeRenderKey]) =>
					htmlArtifactDocumentStream({
						artifactId,
						fileName,
						imageUrl: url,
						storageType: storageType ?? undefined,
						iframeRenderKey,
					}).pipe(Stream.map((read) => HtmlViewMessage.ChangedDocument({ read }))),
			),
		]
	},
	view: (h, { content, download, document }) => {
		const { artifact } = h.props
		const stored = content?.artifact
		const inS3 = stored?.storage_type === 's3'
		const url = download?.data?.downloadUrl
		const rewritten = htmlArtifactDocumentEnabled({
			artifactId: artifact.id,
			fileName: artifact.file_name,
			imageUrl: url,
			storageType: stored?.storage_type,
		})
			? (document?.data ?? null)
			: null
		const text = !inS3 && stored?.content ? stored.content : undefined
		const name = artifactName(artifact.file_name)
		const stamp = artifact.last_updated_at?.toString()
		const frame = h.iframe.attrs({
			src: url,
			// A srcdoc, when there is one, wins over the src.
			srcdoc: rewritten ?? text,
			title: name,
			sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
		})
		return h.div.style({ display: 'contents' }).children(
			h.div
				.key('phead')
				.class('phead')
				.children(
					h.span.class('title ell').children(name),
					h.span.class('sp'),
					url
						? h.a
								.attrs({ href: url, target: '_blank', rel: 'noreferrer' })
								.class('btn ghost sm')
								.children('Open original')
						: null,
					h.slots.children,
				),
			h.div
				.key('doc')
				.class('html-artifact')
				.children(
					content?.isLoading || download?.isLoading ? h.div.class('boot-mark') : null,
					download?.isError
						? h.div.class('empty pad').children('Could not load this page. Reload the page to try again.')
						: null,
					rewritten || text || url ? (stamp === undefined ? frame : frame.key(stamp)) : null,
				),
		)
	},
})

// -- The outline rail --------------------------------------------------------------------------------------------------

const JumpTo = Command.make(
	'app/minimalist/JumpToDocBlock',
	{ args: { scope: Schema.String, index: Schema.Number } },
	({ scope, index }) =>
		Effect.sync(() => {
			jumpTo(scope, index)
			return silent()
		}),
)

// Follows the document's scroll without drawing it again: reports the index of the last heading above the reading line.
const TrackOutline = Mount.makeStream('TrackOutline', { args: { scope: Schema.String } }, (nav: HTMLElement, args) =>
	Stream.callback<number | null>(
		Effect.fnUntraced(function* (queue) {
			yield* Effect.acquireRelease(
				Effect.sync(() => {
					let frame = 0
					let doc: Element | null = null
					const update = () => {
						frame = 0
						// Hidden unless the panel is wide.
						if (!doc || !nav.offsetParent) {
							return
						}
						const line = doc.getBoundingClientRect().top + 96
						const passed = [...nav.querySelectorAll<HTMLElement>('[data-index]')].filter(
							(button) =>
								(document
									.getElementById(`${args.scope}-${button.dataset.index}`)
									?.getBoundingClientRect().top ?? 0) <= line,
						)
						Queue.offerUnsafe(queue, passed.length > 0 ? Number(passed.at(-1)?.dataset.index) : null)
					}
					const onScroll = () => {
						if (!frame) {
							frame = requestAnimationFrame(update)
						}
					}
					const attach = () => {
						doc = nav.closest('.doc')
						doc?.addEventListener('scroll', onScroll, { passive: true })
					}
					// The document may not be in place yet when the rail mounts.
					doc = nav.closest('.doc')
					const retry = doc ? 0 : requestAnimationFrame(attach)
					doc?.addEventListener('scroll', onScroll, { passive: true })
					return () => {
						cancelAnimationFrame(retry)
						doc?.removeEventListener('scroll', onScroll)
						cancelAnimationFrame(frame)
					}
				}),
				(release) => Effect.sync(release),
			)
		}),
	),
)

const OutlineRailMessage = UiSchema.TaggedEnum({
	ChangedCurrent: { current: Schema.NullOr(Schema.Number) },
	ClickedHeading: { index: Schema.Number },
})

/**
 * The outline beside a document read at full width, where there is room to keep it in view. It marks the section you are
 * reading, following the document's scroll without drawing the document again.
 *   OutlineRail(h, { props: { headings, scope } })
 */
const OutlineRail = Html.component({
	name: 'MinimalistOutlineRail',
	props: Schema.Struct({ headings: opaque<readonly Heading[]>(), scope: Schema.String }),
	model: Schema.Struct({ current: Schema.NullOr(Schema.Number) }),
	message: OutlineRailMessage,
	events: UiSchema.TaggedEnum({}),
	restore: false,
}).make({
	init: () => ({ current: null }),
	update: {
		ChangedCurrent: ($, { current }) => $.evolve({ current }),
		ClickedHeading: ($, { index }) => $.run(JumpTo.make({ scope: $.props.scope, index })),
	},
	view: (h, { current }) => {
		const { headings, scope } = h.props
		const top = Math.min(...headings.map((heading) => heading.depth))
		return h.nav
			.attrs({ 'aria-label': 'Document outline', hidden: headings.length < 3 ? '' : undefined })
			.class('doc-toc')
			.onMount(
				TrackOutline({ scope }).pipe(
					Mount.map((index) => OutlineRailMessage.ChangedCurrent({ current: index })),
				),
			)
			.children(
				headings.map((heading) =>
					h.button
						.key(String(heading.index))
						.attrs({
							type: 'button',
							'data-index': String(heading.index),
							'aria-current': heading.index === current ? 'location' : undefined,
						})
						.class(
							[heading.depth === top ? 'top' : '', heading.index === current ? 'on' : '']
								.filter(Boolean)
								.join(' '),
						)
						.style({ paddingLeft: `${8 + (heading.depth - top) * 10}px` })
						.on('click', OutlineRailMessage.ClickedHeading({ index: heading.index }))
						.children(heading.text),
				),
			)
	},
})

// -- The change steps --------------------------------------------------------------------------------------------------

const ChangeStepsMessage = UiSchema.TaggedEnum({
	ClickedStep: { by: Schema.Literals([1, -1]), barId: Schema.String },
	CompletedStep: { at: Schema.Number, of: Schema.Number },
	ClickedHideChanges: {},
})

const ChangeStepsEvents = UiSchema.TaggedEnum({ RequestedHideChanges: {} })

// A run of changed blocks reads as one stretch; step to where each run starts. The stretches are read from the document
// when you step, so they follow whatever it shows now.
const StepChange = Command.make(
	'app/minimalist/StepDocChange',
	{ args: { barId: Schema.String, at: Schema.NullOr(Schema.Number), by: Schema.Literals([1, -1]) } },
	({ barId, at, by }) =>
		Effect.sync(() => {
			const doc = document.getElementById(barId)?.closest('.doc')
			if (!doc) {
				return silent()
			}
			const starts = [...doc.querySelectorAll('.ablock.added, .ablock.changed, .ablock.removed')].filter(
				(block) => !block.previousElementSibling?.matches('.added, .changed, .removed'),
			)
			if (starts.length === 0) {
				return silent()
			}
			const next = ((at ?? (by === 1 ? -1 : 0)) + by + starts.length) % starts.length
			starts[next]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
			return ChangeStepsMessage.CompletedStep({ at: next, of: starts.length })
		}),
)

/**
 * Pinned to the bottom of a document showing changes: steps from one changed stretch to the next. Hiding them asks the
 * owner (`RequestedHideChanges`).
 *   ChangeSteps(h, { props: { count }, onEmit: { RequestedHideChanges: () => ... } })
 */
const ChangeSteps = Html.component({
	name: 'MinimalistChangeSteps',
	props: Schema.Struct({ count: Schema.Number }),
	model: Schema.Struct({ position: Schema.NullOr(Schema.Struct({ at: Schema.Number, of: Schema.Number })) }),
	message: ChangeStepsMessage,
	events: ChangeStepsEvents,
	restore: false,
}).make({
	init: () => ({ position: null }),
	update: {
		ClickedStep: ($, { by, barId }) => $.run(StepChange.make({ barId, at: $.model.position?.at ?? null, by })),
		CompletedStep: ($, { at, of }) => $.evolve({ position: { at, of } }),
		ClickedHideChanges: ($) => $.emit(ChangeStepsEvents.RequestedHideChanges()),
	},
	view: (h, { position }) => {
		if (h.props.count === 0) {
			return h.text('')
		}
		const barId = h.id('change-steps')
		return h.div
			.attrs({ id: barId, role: 'toolbar', 'aria-label': 'Changes' })
			.class('change-steps')
			.children(
				h.button
					.key('previous')
					.attrs({ type: 'button', title: 'Previous change', 'aria-label': 'Previous change' })
					.class('iconbtn')
					.on('click', ChangeStepsMessage.ClickedStep({ by: -1, barId }))
					.children(Icon(h, 'ChevronUp', ChevronUp, { class: 'i sm', strokeWidth: 1.6 })),
				h.button
					.key('next')
					.attrs({ type: 'button', title: 'Next change', 'aria-label': 'Next change' })
					.class('iconbtn')
					.on('click', ChangeStepsMessage.ClickedStep({ by: 1, barId }))
					.children(Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm', strokeWidth: 1.6 })),
				position ? h.span.class('muted').children(`${position.at + 1} of ${position.of}`) : null,
				h.span.class('sep'),
				h.button
					.attrs({ type: 'button' })
					.class('linkbtn')
					.on('click', ChangeStepsMessage.ClickedHideChanges())
					.children('Hide changes'),
			)
	},
})

// -- The document ------------------------------------------------------------------------------------------------------

type Parsed = {
	readonly blocks: string[]
	readonly texts: string[]
	readonly headings: Heading[]
	readonly anchors: DocBlock[]
}

// Parsing every block again is the costly part, so it waits for the text to change (the hook's `useMemo`).
let parsedLast: { readonly content: string; readonly parsed: Parsed } | null = null

const parsedOf = (content: string): Parsed => {
	if (parsedLast?.content === content) {
		return parsedLast.parsed
	}
	const blocks = splitBlocks(body(content))
	const parsed = { blocks, texts: blocks.map(plainText), headings: headingsOf(blocks), anchors: docBlocks(blocks) }
	parsedLast = { content, parsed }
	return parsed
}

const readDraftTarget = (key: string): Draft | null => {
	const stored = read(key)
	if (!stored) {
		return null
	}
	try {
		// SAFETY: the box wrote this key as a `Draft` through `StoreDraftTarget`.
		return JSON.parse(stored) as Draft
	} catch {
		return null
	}
}

const DocumentViewMessage = UiSchema.TaggedEnum({
	ChangedContent: { read: opaque<ContentRead>() },
	ChangedUser: { user: opaque<UserInfoState>() },
	ChangedMembers: { members: opaque<OrgMembersState>() },
	ChangedSession: { read: opaque<SessionRead>() },
	ChangedComments: { read: opaque<CommentsRead>() },
	ChangedVersions: { read: opaque<VersionsRead>() },
	ChangedReading: { read: opaque<VersionRead>() },
	ChangedCompared: { read: opaque<VersionRead>() },
	ChangedPicked: { picked: Schema.NullOr(opaque<Picked>()) },
	ClickedOutline: {},
	RequestedCloseOutline: {},
	PickedHeading: { index: Schema.Number },
	ClickedNewSession: {},
	ClickedSendAll: {},
	SettledSendAll: {},
	ClickedVersions: {},
	RequestedCloseVersions: {},
	PickedVersion: { versionId: Schema.NullOr(Schema.String) },
	ClickedCopyMarkdown: {},
	ClickedCommentSelection: {},
	CompletedCommentSelection: { draft: Schema.NullOr(opaque<Draft>()) },
	ClickedBlockComment: { index: Schema.Number },
	RequestedSaveDraft: { text: Schema.String },
	SettledSaveDraft: {},
	RequestedCloseDraft: {},
	ClickedBackToLatest: {},
	ClickedShowChanges: {},
	ClickedHideChanges: {},
	RequestedToastDocument: { text: Schema.String },
})

const StoreDraftTarget = Command.make(
	'app/minimalist/StoreDocumentDraftTarget',
	{ args: { key: Schema.String, draft: Schema.NullOr(opaque<Draft>()) } },
	({ key, draft }) =>
		Effect.sync(() => {
			write(key, draft === null ? null : JSON.stringify(draft))
			return silent()
		}),
)

const OpenNewSession = Command.make(
	'app/minimalist/OpenNewSessionForComments',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/', search: { task: taskId } }).pipe(Effect.as(silent())),
)

const CopyMarkdown = Command.make(
	'app/minimalist/CopyDocumentMarkdown',
	{ args: { text: Schema.String } },
	({ text }) =>
		Effect.sync(() => {
			copyText(text, 'Markdown copied', 'Could not copy the markdown. Select the text and copy it by hand.')
			return silent()
		}),
)

const SendAll = Command.make(
	'app/minimalist/SendDocumentComments',
	{
		args: {
			sessionId: Schema.NullOr(Schema.String),
			text: Schema.String,
			running: Schema.Boolean,
			artifactId: Schema.String,
			rootIds: Schema.Array(Schema.String),
			count: Schema.Number,
		},
	},
	({ sessionId, text, running, artifactId, rootIds, count }) =>
		askAgentEffect({
			sessionId,
			text,
			running,
			toast: {
				sent: `Sent ${plural(count, 'comment')} to the agent`,
				queued: `${plural(count, 'comment')} queued. They send when the agent finishes.`,
				failed: 'Could not send the comments. They are still here.',
			},
		}).pipe(
			Effect.tap((sent) => (sent ? resolveSentDocComments(artifactId, rootIds) : Effect.void)),
			Effect.as(DocumentViewMessage.SettledSendAll()),
		),
)

const CreateComment = Command.make(
	'app/minimalist/CreateDocumentComment',
	{
		args: {
			user: opaque<UserInfoState>(),
			task: opaque<Task>(),
			artifactId: Schema.String,
			draft: opaque<Draft>(),
			text: Schema.String,
		},
	},
	({ user, task, artifactId, draft, text }) =>
		createDocComment(docCommentScopeOf(user, task), { artifactId, anchor: draft.anchor, text }).pipe(
			Effect.flatMap((saved) =>
				Effect.sync(() => {
					if (saved) {
						return DocumentViewMessage.SettledSaveDraft()
					}
					// Saving fails at once only before the account has loaded; the box stays open with the text.
					toast(UNSAVED_COMMENT)
					return silent()
				}),
			),
		),
)

const CommentOnSelection = Command.make(
	'app/minimalist/CommentOnDocumentSelection',
	{
		args: {
			viewingOld: Schema.Boolean,
			picked: Schema.NullOr(opaque<Picked>()),
			anchors: opaque<readonly DocBlock[]>(),
		},
	},
	({ viewingOld, picked, anchors }) =>
		Effect.sync(() => {
			// Touch screens let you drag the selection's ends after the button shows, so read it again.
			const selection = (viewingOld ? null : readSelection(window.getSelection())) ?? picked?.selection
			if (!selection) {
				return silent()
			}
			const anchor = rangeAnchor(anchors, selection.start, selection.end)
			window.getSelection()?.removeAllRanges()
			return DocumentViewMessage.CompletedCommentSelection({
				draft: anchor ? { block: selection.end.top, anchor, quote: anchor.selectedText } : null,
			})
		}),
)

// What a press or touch that ends in the document leaves selected, and where the Comment button floats.
const pickAt = (doc: HTMLElement, disabled: boolean): Picked | null => {
	const selection = disabled ? null : readSelection(window.getSelection())
	const range = selection ? window.getSelection()?.getRangeAt(0).getBoundingClientRect() : undefined
	if (!selection || !range) {
		return null
	}
	const box = doc.getBoundingClientRect()
	return {
		selection,
		x: range.left + range.width / 2 - box.left,
		y: range.top - box.top + doc.scrollTop,
	}
}

const insidePick = (event: Event) => event.target instanceof Element && event.target.closest('.doc-pick') !== null

// Everything the document does to its own element, in one mount (an element takes one): marks the words comments are
// about, returns to where you were once the text is there, remembers where you are, and reports the text you selected
// when a press or touch ends. The text arrives in child components, so the marks and the place are also kept up as the
// document's content changes.
const HoldDocument = Mount.makeStream(
	'HoldDocument',
	{
		args: {
			artifactId: Schema.String,
			restore: Schema.Boolean,
			disabled: Schema.Boolean,
			spans: opaque<readonly Span[]>(),
		},
	},
	(doc: HTMLDivElement, first, changes) =>
		Stream.callback<Picked | null>(
			Effect.fnUntraced(function* (queue) {
				const handle = yield* Effect.acquireRelease(
					Effect.sync(() => {
						let args = first
						let unmark: (() => void) | undefined
						let waiting = false
						const mark = () => {
							unmark?.()
							unmark = markSpans(args.spans)(doc)
						}
						const place = () => {
							const at = readingAt.get(args.artifactId)
							if (!args.restore || at === undefined) {
								waiting = false
								return
							}
							doc.scrollTop = at
							waiting = Math.abs(doc.scrollTop - at) >= 1
						}
						const onScroll = () => {
							// A scroll the restore itself made, before the text is tall enough, is not where you were.
							if (!waiting) {
								readingAt.set(args.artifactId, doc.scrollTop)
							}
						}
						const onPress = (event: Event) => {
							if (!insidePick(event)) {
								Queue.offerUnsafe(queue, pickAt(doc, args.disabled))
							}
						}
						const observer = new MutationObserver(() => {
							mark()
							if (waiting) {
								place()
							}
						})
						mark()
						place()
						observer.observe(doc, { childList: true, subtree: true, characterData: true })
						doc.addEventListener('scroll', onScroll)
						doc.addEventListener('mouseup', onPress)
						doc.addEventListener('touchend', onPress)
						return {
							change: (next: typeof first) => {
								const moved = next.artifactId !== args.artifactId || next.restore !== args.restore
								args = next
								mark()
								if (moved) {
									waiting = false
								}
								place()
							},
							release: () => {
								observer.disconnect()
								doc.removeEventListener('scroll', onScroll)
								doc.removeEventListener('mouseup', onPress)
								doc.removeEventListener('touchend', onPress)
								unmark?.()
							},
						}
					}),
					(held) => Effect.sync(held.release),
				)
				yield* Stream.runForEach(changes, (next) => Effect.sync(() => handle.change(next))).pipe(
					Effect.forkScoped,
				)
			}),
		),
)

const isPlainLeftClick = (click: {
	readonly button: number
	readonly ctrl: boolean
	readonly meta: boolean
	readonly shift: boolean
	readonly alt: boolean
}) => click.button === 0 && !click.ctrl && !click.meta && !click.shift && !click.alt

const DocumentViewProps = Schema.Struct({
	task: opaque<Task>(),
	artifact: opaque<TaskArtifact>(),
	// Where "Send to agent" posts the comments.
	sessionId: Schema.NullOr(Schema.String),
	// A link naming a comment: its thread scrolls into view once, marked.
	focus: Schema.optional(opaque<PanelFocus>()),
})

type DocumentViewModel = {
	readonly content: ContentRead | null
	readonly versions: VersionsRead | null
	readonly reading: VersionRead | null
	readonly compared: VersionRead | null
	readonly comments: CommentsRead | null
	readonly readingId: string | null
	readonly comparing: boolean
	readonly members: OrgMembersState
}

// What the hooks of the React document derived each render, from the Model and the props.
const derive = (model: DocumentViewModel) => {
	const viewingOld = model.readingId !== null
	const base = docHistoryBase(model.versions?.data)
	const old = model.reading?.data
	const content = viewingOld ? (old?.content ?? '') : (model.content?.artifact?.content ?? '')
	const parsed = parsedOf(content)
	const comparing = model.comparing && base !== null
	const baseContent = model.compared?.data?.content
	const changes: DocChanges | null =
		comparing && !viewingOld && baseContent !== undefined
			? diffBlocks(splitBlocks(body(baseContent)), parsed.blocks)
			: null
	// SAFETY: the query is over the artifact comments collection, whose rows are comments.
	const rows = (model.comments?.data ?? []) as ArtifactComment[]
	const threads = documentThreads(rows, parsed.anchors, parsed.texts)
	return { viewingOld, base, old, content, parsed, comparing, changes, rows, threads }
}

/**
 * One document you can comment on: select any words, or use a block's comment button. Threads sit under the block they
 * are about. Toasts go to the `UiProvider` above it. The `children` slot ends the header row.
 *   DocumentView(h, { props: { task, artifact, sessionId, focus }, slots: { children: [...] } })
 */
const DocumentView = Html.component({
	name: 'MinimalistDocumentArtifact',
	props: DocumentViewProps,
	model: Schema.Struct({
		content: Schema.NullOr(opaque<ContentRead>()),
		user: opaque<UserInfoState>(),
		members: opaque<OrgMembersState>(),
		session: opaque<SessionRead>(),
		comments: Schema.NullOr(opaque<CommentsRead>()),
		versions: Schema.NullOr(opaque<VersionsRead>()),
		reading: Schema.NullOr(opaque<VersionRead>()),
		compared: Schema.NullOr(opaque<VersionRead>()),
		readingId: Schema.NullOr(Schema.String),
		comparing: Schema.Boolean,
		// The comment being written; it is kept in sessionStorage with its text, so the box opens again after a reload.
		draft: Schema.NullOr(opaque<Draft>()),
		// Set when you open the box; a box that came back with its draft leaves focus where it is.
		opened: Schema.Boolean,
		picked: Schema.NullOr(opaque<Picked>()),
		sending: Schema.Boolean,
		outlineOpen: Schema.Boolean,
		versionsOpen: Schema.Boolean,
	}),
	message: DocumentViewMessage,
	events: UiSchema.TaggedEnum({}),
	slots: ['children'],
	restore: false,
}).make({
	init: ({ props }) => ({
		content: null,
		user: NO_USER,
		members: NO_MEMBERS,
		session: noLiveQueryRead(),
		comments: null,
		versions: null,
		reading: null,
		compared: null,
		readingId: null,
		comparing: false,
		draft: readDraftTarget(documentDraftTargetKey(props.artifact.id)),
		opened: false,
		picked: null,
		sending: false,
		outlineOpen: false,
		versionsOpen: false,
	}),
	update: {
		ChangedContent: ($, { read: content }) => $.evolve({ content }),
		ChangedUser: ($, { user }) => $.evolve({ user }),
		ChangedMembers: ($, { members }) => $.evolve({ members }),
		ChangedSession: ($, { read: session }) => $.evolve({ session }),
		ChangedComments: ($, { read: comments }) => $.evolve({ comments }),
		ChangedVersions: ($, { read: versions }) => {
			// A new earlier version to compare against has no text yet.
			const before = docHistoryBase($.model.versions?.data)?.id
			const after = docHistoryBase(versions.data)?.id
			return $.evolve({ versions, compared: before === after ? $.model.compared : null })
		},
		ChangedReading: ($, { read: reading }) => $.evolve({ reading }),
		ChangedCompared: ($, { read: compared }) => $.evolve({ compared }),
		ChangedPicked: ($, { picked }) => $.evolve({ picked }),
		ClickedOutline: ($) => $.evolve({ outlineOpen: true }),
		RequestedCloseOutline: ($) => $.evolve({ outlineOpen: false }),
		PickedHeading: ($, { index }) =>
			$.evolve({ outlineOpen: false }).run(JumpTo.make({ scope: $.props.artifact.id, index })),
		ClickedNewSession: ($) => $.run(OpenNewSession.make({ taskId: $.props.task.id })),
		ClickedSendAll: ($) => {
			const { sessionId, artifact } = $.props
			if (!sessionId || $.model.sending) {
				return $.model
			}
			const { threads } = derive($.model)
			const session = sessionOf($.model.session)
			return $.evolve({ sending: true }).run(
				SendAll.make({
					sessionId,
					text: commentsMessage(
						artifact.file_name,
						threads.open,
						commentAuthorOf($.model.members.membersMap),
					),
					running: session ? isBusy(session.status) : false,
					artifactId: artifact.id,
					rootIds: threads.open.map((thread) => thread.root.id),
					count: threads.open.length,
				}),
			)
		},
		SettledSendAll: ($) => $.evolve({ sending: false }),
		ClickedVersions: ($) => $.evolve({ versionsOpen: true }),
		RequestedCloseVersions: ($) => $.evolve({ versionsOpen: false }),
		PickedVersion: ($, { versionId }) => $.evolve({ versionsOpen: false, readingId: versionId, reading: null }),
		ClickedCopyMarkdown: ($) => $.run(CopyMarkdown.make({ text: derive($.model).content })),
		ClickedCommentSelection: ($) =>
			$.run(
				CommentOnSelection.make({
					viewingOld: $.model.readingId !== null,
					picked: $.model.picked,
					anchors: derive($.model).parsed.anchors,
				}),
			),
		CompletedCommentSelection: ($, { draft }) => {
			const cleared = $.evolve({ picked: null })
			if (draft === null) {
				return cleared.send(
					UiProvider,
					UiStateMessage.ShowedToast({
						text: 'Could not comment on that selection. Select words in the text instead.',
					}),
				)
			}
			return cleared
				.evolve({ draft, opened: true })
				.run(StoreDraftTarget.make({ key: documentDraftTargetKey($.props.artifact.id), draft }))
		},
		ClickedBlockComment: ($, { index }) => {
			const anchor = topBlockAnchor(derive($.model).parsed.anchors, index)
			if (!anchor) {
				return $.model
			}
			const draft: Draft = { block: index, anchor, quote: null }
			return $.evolve({ draft, opened: true }).run(
				StoreDraftTarget.make({ key: documentDraftTargetKey($.props.artifact.id), draft }),
			)
		},
		RequestedSaveDraft: ($, { text }) =>
			$.model.draft === null
				? $.model
				: $.run(
						CreateComment.make({
							user: $.model.user,
							task: $.props.task,
							artifactId: $.props.artifact.id,
							draft: $.model.draft,
							text,
						}),
					),
		SettledSaveDraft: ($) =>
			$.evolve({ draft: null })
				.run(StoreDraftTarget.make({ key: documentDraftTargetKey($.props.artifact.id), draft: null }))
				.run(ClearCommentDraft.make({ key: draftSessionStorageKeys.newComment($.props.artifact.id) })),
		RequestedCloseDraft: ($) =>
			$.evolve({ draft: null }).run(
				StoreDraftTarget.make({ key: documentDraftTargetKey($.props.artifact.id), draft: null }),
			),
		ClickedBackToLatest: ($) => $.evolve({ readingId: null, reading: null }),
		ClickedShowChanges: ($) => $.evolve({ comparing: true }),
		ClickedHideChanges: ($) => $.evolve({ comparing: false }),
		RequestedToastDocument: ($, { text }) => $.send(UiProvider, UiStateMessage.ShowedToast({ text })),
	},
	subscriptions: ({ props, model }) => {
		const id = props.artifact.id
		const baseId = docHistoryBase(model.versions?.data)?.id ?? null
		return [
			Subscription.make('content', [id], ([artifactId]) =>
				artifactContentStream(artifactId).pipe(
					Stream.map((read) => DocumentViewMessage.ChangedContent({ read })),
				),
			),
			Subscription.make(
				'user',
				userInfoStream().pipe(Stream.map((user) => DocumentViewMessage.ChangedUser({ user }))),
			),
			Subscription.make(
				'members',
				orgMembersStream().pipe(Stream.map((members) => DocumentViewMessage.ChangedMembers({ members }))),
			),
			Subscription.make('session', [props.sessionId], ([sessionId]) =>
				sessionStream(sessionId).pipe(Stream.map((read) => DocumentViewMessage.ChangedSession({ read }))),
			),
			Subscription.make('comments', [id], ([artifactId]) =>
				commentsStream(artifactId).pipe(Stream.map((read) => DocumentViewMessage.ChangedComments({ read }))),
			),
			Subscription.make('versions', [id], ([artifactId]) =>
				docVersionsStream(artifactId).pipe(Stream.map((read) => DocumentViewMessage.ChangedVersions({ read }))),
			),
			Subscription.make('reading', [id, model.readingId], ([artifactId, versionId]) =>
				docVersionStream(artifactId, versionId, true).pipe(
					Stream.map((read) => DocumentViewMessage.ChangedReading({ read })),
				),
			),
			Subscription.make('compared', [id, baseId, model.comparing], ([artifactId, versionId, enabled]) =>
				docVersionStream(artifactId, versionId, enabled).pipe(
					Stream.map((read) => DocumentViewMessage.ChangedCompared({ read })),
				),
			),
		]
	},
	view: (h, model) => {
		const { task, artifact: active, sessionId, focus } = h.props
		const { draft, picked, sending } = model
		const derived = derive(model)
		const { viewingOld, base, old, content, parsed, comparing, changes, rows, threads } = derived
		const { blocks, texts, headings, anchors } = parsed
		const { open, resolved, byBlock } = threads
		const versions = model.versions?.data
		const targetSession = sessionOf(model.session)
		const linked = focus?.comment
		// Until the text arrives every thread looks orphaned; placing the link then would scroll to the wrong spot.
		const focused = linked && content ? threadOf(open, linked) : undefined
		const commentsLoading = model.comments === null || model.comments.isLoading
		const closed = linked !== undefined && !commentsLoading && isClosedComment(rows, linked)
		const doc: DocContext = { task, artifactId: active.id, fileName: active.file_name, sessionId }
		// The words open threads are about, and the ones you picked for the comment you are writing.
		const drafted = draft?.quote ? anchorSpan(anchors, draft.anchor) : null
		const spans = viewingOld ? [] : [...open.map((thread) => thread.span), drafted].flatMap((span) => span ?? [])
		const orphans = byBlock.get(-1) ?? []
		const titled = /^#\s/.test(blocks[0] ?? '')
		const meta =
			content || old
				? DocMeta(h, {
						artifact: active,
						versions,
						old,
						base,
						comparing,
						readingId: model.readingId,
						changes,
						baseFailed: model.compared?.isError ?? false,
					})
				: null
		const outlineId = h.id('outline')
		const versionsId = h.id('versions')
		const top = Math.min(...headings.map((heading) => heading.depth))
		const readingId = model.readingId

		const outline =
			headings.length < 3
				? []
				: [
						h.button
							.key('outline-button')
							.attrs({ type: 'button', id: outlineId })
							.class('btn ghost outline-btn')
							.on('click', DocumentViewMessage.ClickedOutline())
							.children(Icon(h, 'ListTree', ListTree, { class: 'i sm', strokeWidth: 1.6 }), ' Outline'),
						Menu(h, {
							key: 'outline-menu',
							props: {
								anchorId: outlineId,
								open: model.outlineOpen,
								placement: 'below-start',
								width: 300,
							},
							onEmit: { RequestedClose: () => DocumentViewMessage.RequestedCloseOutline() },
							slots: {
								body: headings.map((heading) =>
									MenuItem(h, {
										label: h.span
											.class('ell')
											.style({ paddingLeft: `${(heading.depth - top) * 12}px` })
											.children(heading.text),
										onSelect: DocumentViewMessage.PickedHeading({ index: heading.index }),
									}).key(String(heading.index)),
								),
							},
						}),
					]

		const versionsMenu =
			versions && versions.archived.length > 0
				? [
						h.button
							.key('versions-button')
							.attrs({ type: 'button', id: versionsId, title: 'Versions', 'aria-label': 'Versions' })
							.class('iconbtn')
							.on('click', DocumentViewMessage.ClickedVersions())
							.children(Icon(h, 'History', History, { class: 'i sm', strokeWidth: 1.6 })),
						Menu(h, {
							key: 'versions-menu',
							props: {
								anchorId: versionsId,
								open: model.versionsOpen,
								placement: 'below-end',
								width: 240,
							},
							onEmit: { RequestedClose: () => DocumentViewMessage.RequestedCloseVersions() },
							slots: {
								body: [
									MenuItem(h, {
										label: 'Latest',
										detail: formatAgo(versions.latest.createdAt),
										checked: readingId === null,
										onSelect: DocumentViewMessage.PickedVersion({ versionId: null }),
									}).key('latest'),
									...[...versions.archived]
										.sort((a, b) => b.createdAt - a.createdAt)
										.map((version) =>
											MenuItem(h, {
												label: version.label,
												detail: formatAgo(version.createdAt),
												checked: readingId === version.id,
												onSelect: DocumentViewMessage.PickedVersion({ versionId: version.id }),
											}).key(version.id),
										),
								],
							},
						}),
					]
				: []

		return h.div.style({ display: 'contents' }).children(
			h.div
				.key('phead')
				.class('phead')
				.children(
					outline,
					h.span.class('sp'),
					targetSession
						? h.span
								.attr('title', sessionName(targetSession))
								.class('meta comment-target')
								.children(`Send to ${sessionName(targetSession)}`)
						: h.a
								.attr('href', hrefOf({ to: '/', search: { task: task.id } }))
								.class('btn ghost sm comment-target')
								.on(
									'click',
									(click) =>
										isPlainLeftClick(click) ? DocumentViewMessage.ClickedNewSession() : undefined,
									{ preventDefault: true },
								)
								.children('New session to send comments'),
					open.length > 0 && !viewingOld
						? h.button
								.key('send-all')
								.attrs({ type: 'button' })
								.class('btn primary sm')
								.disabled(!sessionId || sending)
								.on('click', DocumentViewMessage.ClickedSendAll())
								.children(`Send ${plural(open.length, 'comment')} to the agent`)
						: null,
					versionsMenu,
					ArtifactShare(h, {
						props: { artifactId: active.id, taskId: task.id },
						onEmit: { RequestedToast: ({ text }) => DocumentViewMessage.RequestedToastDocument({ text }) },
					}),
					h.button
						.key('copy-markdown')
						.attrs({ type: 'button', title: 'Copy markdown', 'aria-label': 'Copy markdown' })
						.class('iconbtn')
						.disabled(!content)
						.on('click', DocumentViewMessage.ClickedCopyMarkdown())
						.children(Icon(h, 'Copy', Copy, { class: 'i sm', strokeWidth: 1.6 })),
					h.slots.children,
				),
			h.div
				.key('doc')
				.class('doc')
				.onMount(
					HoldDocument({
						artifactId: active.id,
						restore: Boolean(content) && !linked && !viewingOld,
						disabled: viewingOld,
						spans,
					}).pipe(Mount.map((next) => DocumentViewMessage.ChangedPicked({ picked: next }))),
				)
				.children(
					OutlineRail(h, { props: { headings, scope: active.id } }),
					picked
						? h.button
								.key('pick')
								.attrs({ type: 'button' })
								.class('doc-pick')
								.style({ left: `${picked.x}px`, top: `${picked.y}px` })
								// Keep the selection while the press lands.
								.on('mousedown', () => undefined, { preventDefault: 'always' })
								.on('click', DocumentViewMessage.ClickedCommentSelection())
								.children(
									Icon(h, 'MessageSquarePlus', MessageSquarePlus, {
										class: 'i sm',
										strokeWidth: 1.6,
									}),
									' Comment',
								)
						: null,
					closed && !viewingOld
						? h.div.key('closed').class('doc-note').children('The linked comment is resolved or deleted.')
						: null,
					model.reading?.isError
						? h.div
								.key('old-failed')
								.class('doc-note')
								.children(
									'Could not load this version.',
									' ',
									h.button
										.attrs({ type: 'button' })
										.class('linkbtn')
										.on('click', DocumentViewMessage.ClickedBackToLatest())
										.children('Back to latest'),
								)
						: null,
					model.content?.isLoading ||
						(readingId !== null && (model.reading === null || model.reading.isPending))
						? h.div.key('loading').class('boot-mark')
						: null,
					titled ? null : meta,
					blocks.flatMap((block, index) => [
						...RemovedBlocks(h, changes?.removed.get(index), `before-${index}`),
						h.div
							.key(`block-${index}`)
							.attrs({ id: `${active.id}-${index}`, 'data-block': String(index) })
							.class(
								[
									'ablock',
									!viewingOld && draft?.block === index ? 'composing' : '',
									changes?.marks.get(index) ?? '',
								]
									.filter(Boolean)
									.join(' '),
							)
							.children(
								Prose(h, {
									key: `prose-${index}`,
									props: { text: block },
									onEmit: {
										RequestedToast: ({ text }) =>
											DocumentViewMessage.RequestedToastDocument({ text }),
									},
								}),
								texts[index] && !viewingOld
									? h.button
											.key('add')
											.attrs({
												type: 'button',
												title: 'Comment',
												'aria-label': 'Comment on this block',
											})
											.class('ablock-add')
											.on('click', DocumentViewMessage.ClickedBlockComment({ index }))
											.children(
												Icon(h, 'MessageSquarePlus', MessageSquarePlus, {
													class: 'i sm',
													strokeWidth: 1.6,
												}),
											)
									: null,
								(viewingOld ? [] : (byBlock.get(index) ?? [])).map((thread) =>
									ThreadCard(h, {
										key: thread.root.id,
										props: { thread, doc, focus: thread === focused ? focus : undefined },
									}),
								),
								!viewingOld && draft?.block === index
									? CommentBox(h, {
											key: `draft-${index}`,
											props: {
												placeholder: 'Comment',
												action: 'Comment',
												quote: draft.quote,
												draftKey: draftSessionStorageKeys.newComment(active.id),
												focus: model.opened,
											},
											onEmit: {
												RequestedSave: ({ text }) =>
													DocumentViewMessage.RequestedSaveDraft({ text }),
												RequestedClose: () => DocumentViewMessage.RequestedCloseDraft(),
											},
										})
									: null,
							),
						index === 0 && titled ? meta : null,
					]),
					RemovedBlocks(h, changes?.removed.get(blocks.length), 'after'),
					changes
						? ChangeSteps(h, {
								props: { count: changes.marks.size + changes.removed.size },
								onEmit: { RequestedHideChanges: () => DocumentViewMessage.ClickedHideChanges() },
							})
						: null,
					orphans.length > 0 && content && !viewingOld
						? h.div
								.key('orphans')
								.class('ablock orphan')
								.children(
									h.div.class('lbl').children('On text that has since changed'),
									orphans.map((thread) =>
										ThreadCard(h, {
											key: thread.root.id,
											props: { thread, doc, focus: thread === focused ? focus : undefined },
										}),
									),
								)
						: null,
					resolved.length > 0 && content && !viewingOld
						? ResolvedThreads(h, { props: { threads: resolved, doc } })
						: null,
					open.length === 0 && draft === null && !viewingOld && content
						? h.div
								.key('hint')
								.class('doc-hint')
								.children('Select any text to comment on it for the agent.')
						: null,
				),
		)
	},
})

type H = Html.H<typeof DocumentViewMessage.Type>

/** The line under a document's title: what it is and how recent, or which version or changes are showing. */
const DocMeta = (
	h: H,
	input: {
		readonly artifact: TaskArtifact
		readonly versions: VersionsRead['data']
		readonly old: VersionRead['data']
		readonly base: ReturnType<typeof docHistoryBase>
		readonly comparing: boolean
		readonly readingId: string | null
		readonly changes: DocChanges | null
		readonly baseFailed: boolean
	},
) => {
	const { artifact, versions, old, base, changes } = input
	if (input.readingId !== null && old) {
		return h.div
			.key('meta')
			.class('doc-meta')
			.children(
				`${old.label} · ${formatAgo(old.createdAt)} ·`,
				' ',
				h.button
					.attrs({ type: 'button' })
					.class('linkbtn')
					.on('click', DocumentViewMessage.ClickedBackToLatest())
					.children('Back to latest'),
			)
	}
	if (input.comparing && base) {
		return h.div
			.key('meta')
			.class('doc-meta')
			.children(
				`${changesSummary(base.versionNumber, changes, input.baseFailed)} ·`,
				' ',
				h.button
					.attrs({ type: 'button' })
					.class('linkbtn')
					.on('click', DocumentViewMessage.ClickedHideChanges())
					.children('Hide changes'),
			)
	}
	return h.div
		.key('meta')
		.class('doc-meta')
		.children(
			[
				docKind(artifact.file_name),
				`updated ${formatAgo(toMs(artifact.last_updated_at))}`,
				versions && versions.archived.length > 0 ? `v${versions.archived.length + 1}` : null,
			]
				.filter(Boolean)
				.join(' · '),
			base
				? [
						' · ',
						h.button
							.attrs({ type: 'button' })
							.class('linkbtn')
							.on('click', DocumentViewMessage.ClickedShowChanges())
							.children('Show changes'),
					]
				: null,
		)
}

/** Blocks the latest revision dropped, shown struck through where they were. */
const RemovedBlocks = (h: H, blocks: string[] | undefined, scope: string) =>
	(blocks ?? []).map((text, n) =>
		h.div
			.key(`removed-${scope}-${n}`)
			.attr('aria-label', 'Removed in the latest revision')
			.class('ablock removed')
			.children(
				Prose(h, {
					key: `removed-${scope}-${n}`,
					props: { text },
					onEmit: {
						RequestedToast: ({ text: toastText }) =>
							DocumentViewMessage.RequestedToastDocument({ text: toastText }),
					},
				}),
			),
	)

/**
 * One artifact: an image or web page the agent saved, or a document you can comment on. The children end its header
 * row. Draw it under a `UiProvider`, which shows its toasts.
 *   ArtifactView(h, { task, artifact, sessionId, focus, children: [...] })
 */
export const ArtifactView = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly task: Task
		readonly artifact: TaskArtifact
		readonly sessionId: string | null
		readonly focus?: PanelFocus | undefined
		readonly children?: View.Input<Msg> | undefined
	},
) => {
	const { task, artifact, sessionId, focus } = input
	const slots = { children: input.children ?? null }
	if (isImageArtifact(artifact)) {
		return ImageView(h, { key: artifact.id, props: { artifact }, slots })
	}
	if (isHtmlArtifact(artifact)) {
		return HtmlView(h, { key: artifact.id, props: { artifact }, slots })
	}
	return DocumentView(h, { key: artifact.id, props: { task, artifact, sessionId, focus }, slots })
}

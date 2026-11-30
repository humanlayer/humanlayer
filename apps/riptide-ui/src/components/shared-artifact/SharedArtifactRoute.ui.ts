import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { SharedArtifactResolution } from '@humanlayer/riptide-api-contract/api/public/artifacts/resolve'
import type { ArtifactCommentProjectionRow } from '@humanlayer/ui/artifact-viewer-v2'
import type { ArtifactViewMode } from '@humanlayer/ui/components/artifact-viewer'
import { ArtifactViewer } from '@humanlayer/ui/components/artifact-viewer.ui'
import { Card } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { bridgeStream, hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { clampArtifactViewMode } from '@humanlayer/ui/lib/file-types'
import { eq } from '@tanstack/db'
import { Effect, Match, Predicate, Queue, Schema, Stream } from 'effect'
import { FileQuestion } from 'lucide'
import { hash } from 'ohash'

import { ArtifactViewerV2 } from '@/components/artifact-viewer-v2/ArtifactViewerV2.ui'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { liveQueryStream } from '@/effect-ui/live-query.ui'
import { apiQueryStream } from '@/effect-ui/query.ui'
import { navigate, routerStateStream } from '@/effect-ui/router.ui'
import { type AccountUser, type GuestArtifactIdentity } from '@/hooks/shared-artifact/useGuestArtifactIdentity'
import {
	accountIdentityOf,
	guestIdentityOf,
	type GuestIdentityPrompt,
	initialAnonymousAuthorId,
	initialGuestIdentity,
	makeGuestIdentityPrompt,
	rememberGuestIdentity,
} from '@/hooks/shared-artifact/useGuestArtifactIdentity.ui'
import {
	createPublicArtifactCommentMutations,
	optimisticCommentRowsStream,
	type PublicArtifactCommentMutations,
} from '@/hooks/shared-artifact/usePublicArtifactCommentMutations.ui'
import {
	createSharedArtifactCollection,
	type SharedArtifactCollection,
} from '@/hooks/shared-artifact/useSharedArtifactCollection'
import {
	collectionLeaseStream,
	SharedArtifactCollectionSchema,
} from '@/hooks/shared-artifact/useSharedArtifactCollection.ui'
import { createSharedArtifactCommentsCollection } from '@/hooks/shared-artifact/useSharedArtifactCommentsCollection'
import { SharedArtifactCommentsCollectionSchema } from '@/hooks/shared-artifact/useSharedArtifactCommentsCollection.ui'
import {
	refetchCommentAuthorsEffect,
	shareLinkAuthorsStream,
	shareLinkCommentsStream,
	shareLinkReviewOf,
	type ShareLinkCommentsRead,
} from '@/hooks/shared-artifact/useShareLinkArtifactReview.ui'
import { browserSwitchOrganization } from '@/hooks/use-browser-auth.ui'
import { openInNativeApp, planDeepLinkHandoff } from '@/hooks/useDeepLinkHandoff.ui'
import { authenticatedArtifactDestination } from '@/lib/auth-routing'

import { GuestCommentIdentityDialog } from './GuestCommentIdentityDialog.ui'
import { SharedArtifactShell } from './SharedArtifactShell.ui'

type Resolution = SharedArtifactResolution

const DOWNLOAD_URL_STALE_TIME_MS = 45 * 60 * 1000

// -- Loading and unavailable ---------------------------------------------------------------------------------------------

const SharedArtifactLoadingBody = <Msg>(h: Html.H<Msg>) =>
	h.div
		.class('flex min-h-[50vh] w-full items-center justify-center')
		.attrs({ 'aria-label': 'Loading shared artifact' })
		.children(SyncGridAnimation(h, { variant: 'snake', speed: 120, class: 'w-8 text-muted-foreground' }))

const SharedArtifactUnavailableBody = <Msg>(h: Html.H<Msg>) =>
	h.div
		.class('flex min-h-[50vh] w-full items-center justify-center p-6')
		.children(
			Card(h, { class: 'max-w-md p-8 text-center' }).children(
				Icon(h, 'FileQuestion', FileQuestion, { class: 'mx-auto mb-4 h-12 w-12 text-muted-foreground' }),
				h.h1.class('mb-2 font-mono text-base font-medium').children('Shared artifact unavailable'),
				h.p
					.class('text-sm text-muted-foreground')
					.children(
						'This link may have been turned off, or you may need to sign in with an account that has access.',
					),
			),
		)

const SharedArtifactLoading = <Msg>(h: Html.H<Msg>) =>
	SharedArtifactShell(h, { props: {}, slots: { content: SharedArtifactLoadingBody(h) } })

const SharedArtifactUnavailable = <Msg>(h: Html.H<Msg>) =>
	SharedArtifactShell(h, { props: {}, slots: { content: SharedArtifactUnavailableBody(h) } })

// -- Redirecting destinations --------------------------------------------------------------------------------------------

const GoToAuthenticatedArtifact = Command.make(
	'app/shared-artifact/GoToAuthenticatedArtifact',
	{ args: { taskId: Schema.String, artifactId: Schema.String } },
	({ taskId, artifactId }) =>
		navigate(authenticatedArtifactDestination(taskId, artifactId)).pipe(Effect.as(Component.noop)),
)

// An authenticated viewer is sent to the artifact in its task, once, as the page loads.
const AuthenticatedDestination = Html.component({
	name: 'SharedArtifactAuthenticatedDestination',
	props: Schema.Struct({ taskId: Schema.String, artifactId: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: ($) =>
		$.set({}).run(GoToAuthenticatedArtifact.make({ taskId: $.props.taskId, artifactId: $.props.artifactId })),
	update: {},
	view: (h) => SharedArtifactLoading(h),
})

// Switches organization (the browser may leave for the system browser), then goes to the artifact; a failed switch stays here.
const SwitchOrganizationThenGo = Command.make(
	'app/shared-artifact/SwitchOrganizationThenGo',
	{ args: { organizationId: Schema.String, taskId: Schema.String, artifactId: Schema.String } },
	({ organizationId, taskId, artifactId }) =>
		browserSwitchOrganization({ organizationId }).pipe(
			Effect.andThen(navigate(authenticatedArtifactDestination(taskId, artifactId))),
			Effect.ignore,
			Effect.as(Component.noop),
		),
)

const OrganizationSwitchDestination = Html.component({
	name: 'SharedArtifactOrganizationSwitchDestination',
	props: Schema.Struct({ workosOrganizationId: Schema.String, taskId: Schema.String, artifactId: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	restore: false,
}).make({
	init: ($) =>
		$.set({}).run(
			SwitchOrganizationThenGo.make({
				organizationId: $.props.workosOrganizationId,
				taskId: $.props.taskId,
				artifactId: $.props.artifactId,
			}),
		),
	update: {},
	view: (h) => SharedArtifactLoading(h),
})

// -- The viewers ---------------------------------------------------------------------------------------------------------

const SharedArtifactContent = Schema.Struct({ content: Schema.String, file_name: Schema.String })

const SharedArtifactViewerMessage = UiSchema.TaggedEnum({ PickedViewMode: { mode: opaque<ArtifactViewMode>() } })

// The document in the V2 viewer, fullscreen presentation: no split-view pane chrome, the rail open by default, and no
// keyboard ownership, since the app's fullscreen overlay is never open here.
const SharedArtifactViewer = Html.component({
	name: 'SharedArtifactViewer',
	props: Schema.Struct({
		artifactId: Schema.String,
		artifact: SharedArtifactContent,
		review: Schema.NullOr(opaque<ShareReview>()),
	}),
	model: Schema.Struct({ viewMode: opaque<ArtifactViewMode>() }),
	message: SharedArtifactViewerMessage,
	restore: false,
}).make({
	init: () => ({ viewMode: 'rendered' }),
	update: {
		PickedViewMode: ($, { mode }) => $.evolve({ viewMode: mode }),
	},
	// flex-col stretches the viewer across the row: its inline-size containment gives it no intrinsic width, so as a
	// row flex item it would shrink to 0px.
	view: (h, model) =>
		h.div.class('mx-auto flex w-full max-w-[80rem] flex-col p-6').children(
			ArtifactViewerV2(h, {
				props: {
					artifactId: h.props.artifactId,
					review: h.props.review,
					content: h.props.artifact.content,
					fileName: h.props.artifact.file_name,
					displayMode: 'fullscreen',
					viewMode: model.viewMode,
					showDiffTab: false,
				},
				// The other events are the signed-in app's (search, editor, versions); this page has none of them.
				onEmit: (event) =>
					Predicate.isTagged(event, 'RequestedViewMode')
						? SharedArtifactViewerMessage.PickedViewMode({ mode: event.mode })
						: undefined,
			}),
		),
})

type ShareReview = ReturnType<typeof shareLinkReviewOf>

const SharedStoredFileViewerMessage = UiSchema.TaggedEnum({
	ChangedDownload: { download: opaque<DownloadRead>() },
	PickedViewMode: { mode: opaque<ArtifactViewMode>() },
})

const downloadStream = (artifactId: string, shareKey: string) =>
	apiQueryStream((api) => ({
		...api.queryClient.public.artifacts.downloadUrl.queryOptions({ input: { artifactId, shareKey } }),
		staleTime: DOWNLOAD_URL_STALE_TIME_MS,
		retry: false,
	}))

type DownloadRead = Stream.Success<ReturnType<typeof downloadStream>>

// S3 artifacts (HTML, images, PDFs) sync with empty content and cannot take comments, so they render from a presigned URL
// in the file viewer, as signed-in generic artifacts do.
const SharedStoredFileViewer = Html.component({
	name: 'SharedStoredFileViewer',
	props: Schema.Struct({ artifactId: Schema.String, shareKey: Schema.String, fileName: Schema.String }),
	// `null` until the query reported: it was loading until then.
	model: Schema.Struct({
		download: Schema.NullOr(opaque<DownloadRead>()),
		view: Schema.Literals(['rendered', 'raw']),
	}),
	message: SharedStoredFileViewerMessage,
	restore: false,
}).make({
	init: () => ({ download: null, view: 'rendered' }),
	update: {
		ChangedDownload: ($, { download }) => $.evolve({ download }),
		PickedViewMode: ($, { mode }) => (mode === 'diff' ? $.model : $.evolve({ view: mode })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('download-url', [props.artifactId, props.shareKey], ([artifactId, shareKey]) =>
			downloadStream(artifactId, shareKey).pipe(
				Stream.map((download) => SharedStoredFileViewerMessage.ChangedDownload({ download })),
			),
		),
	],
	view: (h, { download, view }) => {
		if (download === null || download.isLoading) {
			return SharedArtifactLoadingBody(h)
		}
		if (download.isError) {
			return SharedArtifactUnavailableBody(h)
		}
		return h.div.class('mx-auto w-full max-w-[80rem] p-6').children(
			ArtifactViewer(h, {
				content: '',
				fileName: h.props.fileName,
				imageUrl: download.data?.downloadUrl ?? null,
				storageType: 's3',
				tabValue: clampArtifactViewMode(h.props.fileName, view),
				onTabValueChange: (mode) => SharedStoredFileViewerMessage.PickedViewMode({ mode }),
				showDownloadButton: true,
				showHotkeyHints: false,
			}),
		)
	},
})

// -- Comments on a share link --------------------------------------------------------------------------------------------

// What the viewer's comment callbacks tell the scope.
export const GuestEvent = UiSchema.TaggedEnum({
	RequestedDialog: {},
	Remembered: { identity: opaque<GuestArtifactIdentity>() },
})
type GuestEvent = typeof GuestEvent.Type

type AuthorsRead = Stream.Success<ReturnType<typeof shareLinkAuthorsStream>>

// What the viewer's comment callbacks reach later, made once per instance in `init`: the mutations, the pending
// identity request, and the identity and storage key the Model derived last (kept current by `SyncReviewControls`).
interface ReviewControls {
	readonly mutations: PublicArtifactCommentMutations
	readonly prompt: GuestIdentityPrompt
	readonly listeners: Set<(event: GuestEvent) => void>
	readonly current: { identity: GuestArtifactIdentity | null; storageKey: string }
}

export const makeReviewControls = (input: {
	readonly artifactId: string
	readonly shareKey: string
	readonly commentsCollection: { utils: { awaitTxId: (txId: number, timeout: number) => Promise<unknown> } }
	readonly identity: GuestArtifactIdentity | null
	readonly storageKey: string
}): ReviewControls => {
	const prompt = makeGuestIdentityPrompt()
	const listeners = new Set<(event: GuestEvent) => void>()
	const current = { identity: input.identity, storageKey: input.storageKey }
	const notify = (event: GuestEvent) => {
		for (const listener of listeners) {
			listener(event)
		}
	}
	const mutations = createPublicArtifactCommentMutations(() => ({
		artifactId: input.artifactId,
		shareKey: input.shareKey,
		commentsCollection: input.commentsCollection,
		// The identity is known, or the dialog opens and the promise settles when it is submitted or cancelled.
		requireGuestIdentity: () =>
			Effect.runPromise(prompt.require(current.identity, () => notify(GuestEvent.RequestedDialog()))),
		rememberGuestIdentity: (identity) => {
			Effect.runSync(rememberGuestIdentity(current.storageKey, identity))
			notify(GuestEvent.Remembered({ identity }))
		},
		onConfirmed: () => Effect.runPromise(refetchCommentAuthorsEffect(input.artifactId, input.shareKey)),
	}))
	return { mutations, prompt, listeners, current }
}

const guestEventsStream = (controls: ReviewControls): Stream.Stream<GuestEvent> =>
	Stream.callback<GuestEvent>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const listener = (event: GuestEvent) => {
					Queue.offerUnsafe(queue, event)
				}
				controls.listeners.add(listener)
				return listener
			}),
			(listener) => Effect.sync(() => controls.listeners.delete(listener)),
		),
	)

const SyncReviewControls = Command.make(
	'app/shared-artifact/SyncReviewControls',
	{
		args: {
			controls: opaque<ReviewControls>(),
			identity: opaque<GuestArtifactIdentity | null>(),
			storageKey: Schema.String,
		},
	},
	({ controls, identity, storageKey }) =>
		Effect.sync(() => {
			controls.current.identity = identity
			controls.current.storageKey = storageKey
		}).pipe(Effect.as(Component.noop)),
)

const ProvideGuestIdentity = Command.make(
	'app/shared-artifact/ProvideGuestIdentity',
	{
		args: {
			prompt: opaque<GuestIdentityPrompt>(),
			guestName: Schema.String,
			guestEmail: Schema.optional(Schema.String),
		},
	},
	({ prompt, guestName, guestEmail }) =>
		Effect.sync(() => prompt.provide({ guestName, guestEmail })).pipe(Effect.as(Component.noop)),
)

const CancelGuestIdentity = Command.make(
	'app/shared-artifact/CancelGuestIdentity',
	{ args: { prompt: opaque<GuestIdentityPrompt>() } },
	({ prompt }) => Effect.sync(() => prompt.cancel()).pipe(Effect.as(Component.noop)),
)

const SharedArtifactCommentScopeMessage = UiSchema.TaggedEnum({
	ChangedAccountUser: { user: opaque<AccountUser | null>() },
	ChangedComments: { read: opaque<ShareLinkCommentsRead>() },
	ChangedAuthors: { read: opaque<AuthorsRead>() },
	ChangedOptimisticRows: { rows: opaque<readonly ArtifactCommentProjectionRow[]>() },
	RequestedGuestIdentityDialog: {},
	RememberedGuestIdentity: { identity: opaque<GuestArtifactIdentity>() },
	SubmittedGuestIdentityDialog: { guestName: Schema.String, guestEmail: Schema.optional(Schema.String) },
	RequestedBackGuestIdentityDialog: {},
})

const sameAccountUser = (a: AccountUser | null, b: AccountUser | null) =>
	a === b ||
	(a !== null &&
		b !== null &&
		a.id === b.id &&
		a.email === b.email &&
		a.firstName === b.firstName &&
		a.lastName === b.lastName)

const accountUserOf = (auth: { readonly user: AccountUser | null }): AccountUser | null =>
	auth.user === null
		? null
		: { id: auth.user.id, email: auth.user.email, firstName: auth.user.firstName, lastName: auth.user.lastName }

const currentAccountUser = (): AccountUser | null =>
	hasBridge(AuthBridge) ? accountUserOf(readBridge(AuthBridge)) : null

// The hook's `identity` and the key `rememberIdentity` writes to, for the Model's pieces.
const identityOf = (
	artifactId: string,
	shareKey: string,
	state: {
		readonly user: AccountUser | null
		readonly anonymousAuthorId: string
		readonly guestIdentity: GuestArtifactIdentity | null
	},
) =>
	guestIdentityOf({
		artifactId,
		shareKey,
		account: accountIdentityOf(artifactId, shareKey, state.user, state.anonymousAuthorId),
		guestIdentity: state.guestIdentity,
	})

const syncControls = (
	props: { readonly artifactId: string; readonly shareKey: string },
	controls: ReviewControls,
	state: {
		readonly user: AccountUser | null
		readonly anonymousAuthorId: string
		readonly guestIdentity: GuestArtifactIdentity | null
	},
) => {
	const { identity, key } = identityOf(props.artifactId, props.shareKey, state)
	return SyncReviewControls.make({ controls, identity, storageKey: key })
}

// The share-link review (comments from the share-link collection, authors from the public API, guest writes with optimistic
// rows) around the viewer and the guest identity dialog. Guests reply and comment but do not resolve, delete or send feedback
// to the agent. Re-key it when `artifactId` or `shareKey` change.
const SharedArtifactCommentScope = Html.component({
	name: 'SharedArtifactCommentScope',
	props: Schema.Struct({ artifact: SharedArtifactContent, artifactId: Schema.String, shareKey: Schema.String }),
	model: Schema.Struct({
		user: opaque<AccountUser | null>(),
		// Fixed when the scope starts, as the hook's `useState` initialiser did.
		anonymousAuthorId: Schema.String,
		guestIdentity: opaque<GuestArtifactIdentity | null>(),
		dialogOpen: Schema.Boolean,
		commentsCollection: SharedArtifactCommentsCollectionSchema,
		controls: opaque<ReviewControls>(),
		comments: Schema.NullOr(opaque<ShareLinkCommentsRead>()),
		authors: Schema.NullOr(opaque<AuthorsRead>()),
		optimisticRows: opaque<readonly ArtifactCommentProjectionRow[]>(),
	}),
	message: SharedArtifactCommentScopeMessage,
	restore: false,
}).make({
	init: ($) => {
		const { artifactId, shareKey } = $.props
		const user = currentAccountUser()
		const commentsCollection = createSharedArtifactCommentsCollection({ artifactId, shareKey })
		const anonymousAuthorId = initialAnonymousAuthorId(artifactId, shareKey, user)
		const guestIdentity = initialGuestIdentity(artifactId, shareKey)
		const { identity, key } = identityOf(artifactId, shareKey, { user, anonymousAuthorId, guestIdentity })
		return $.set({
			user,
			anonymousAuthorId,
			guestIdentity,
			dialogOpen: false,
			commentsCollection,
			controls: makeReviewControls({ artifactId, shareKey, commentsCollection, identity, storageKey: key }),
			comments: null,
			authors: null,
			optimisticRows: [],
		})
	},
	update: {
		ChangedAccountUser: ($, { user }) =>
			$.evolve({ user }).run(syncControls($.props, $.model.controls, { ...$.model, user })),
		ChangedComments: ($, { read }) => $.evolve({ comments: read }),
		ChangedAuthors: ($, { read }) => $.evolve({ authors: read }),
		ChangedOptimisticRows: ($, { rows }) => $.evolve({ optimisticRows: rows }),
		RequestedGuestIdentityDialog: ($) => $.evolve({ dialogOpen: true }),
		RememberedGuestIdentity: ($, { identity }) =>
			$.evolve({ guestIdentity: identity }).run(
				syncControls($.props, $.model.controls, { ...$.model, guestIdentity: identity }),
			),
		SubmittedGuestIdentityDialog: ($, { guestName, guestEmail }) =>
			$.evolve({ dialogOpen: false }).run(
				ProvideGuestIdentity.make({ prompt: $.model.controls.prompt, guestName, guestEmail }),
			),
		RequestedBackGuestIdentityDialog: ($) =>
			$.evolve({ dialogOpen: false }).run(CancelGuestIdentity.make({ prompt: $.model.controls.prompt })),
	},
	subscriptions: ({ model, props }) => [
		Subscription.make(
			'account-user',
			bridgeStream(AuthBridge).pipe(
				Stream.map(accountUserOf),
				Stream.changesWith(sameAccountUser),
				Stream.map((user) => SharedArtifactCommentScopeMessage.ChangedAccountUser({ user })),
			),
		),
		Subscription.make(
			'guest-identity-events',
			guestEventsStream(model.controls).pipe(
				Stream.map((event) =>
					Match.value(event).pipe(
						Match.tagsExhaustive({
							RequestedDialog: () => SharedArtifactCommentScopeMessage.RequestedGuestIdentityDialog(),
							Remembered: ({ identity }) =>
								SharedArtifactCommentScopeMessage.RememberedGuestIdentity({ identity }),
						}),
					),
				),
			),
		),
		Subscription.make('comments-collection', collectionLeaseStream(model.commentsCollection)),
		Subscription.make('share-link-comments', [props.artifactId], ([artifactId]) =>
			shareLinkCommentsStream(model.commentsCollection, artifactId).pipe(
				Stream.map((read) => SharedArtifactCommentScopeMessage.ChangedComments({ read })),
			),
		),
		Subscription.make('share-link-authors', [props.artifactId, props.shareKey], ([artifactId, shareKey]) =>
			shareLinkAuthorsStream(artifactId, shareKey).pipe(
				Stream.map((read) => SharedArtifactCommentScopeMessage.ChangedAuthors({ read })),
			),
		),
		Subscription.make(
			'optimistic-comment-rows',
			optimisticCommentRowsStream(model.controls.mutations).pipe(
				Stream.map((rows) => SharedArtifactCommentScopeMessage.ChangedOptimisticRows({ rows })),
			),
		),
	],
	view: (h, model) => {
		const { artifact, artifactId, shareKey } = h.props
		const { identity } = identityOf(artifactId, shareKey, model)
		const review = shareLinkReviewOf({
			commentRows: model.comments?.data,
			commentsReady: model.comments?.isReady ?? false,
			authorsData: model.authors?.data,
			optimisticRows: model.optimisticRows,
			persistence: model.controls.mutations.persistence,
			identity,
		})
		return SharedArtifactShell(h, {
			props: { title: artifact.file_name, permission: 'comment' },
			slots: {
				content: [
					SharedArtifactViewer(h, { props: { artifactId, artifact, review } }),
					GuestCommentIdentityDialog(h, {
						props: { open: model.dialogOpen },
						onEmit: {
							Submitted: ({ guestName, guestEmail }) =>
								SharedArtifactCommentScopeMessage.SubmittedGuestIdentityDialog({
									guestName,
									guestEmail,
								}),
							RequestedBack: () => SharedArtifactCommentScopeMessage.RequestedBackGuestIdentityDialog(),
						},
					}),
				],
			},
		})
	},
})

// -- The shared artifact itself ------------------------------------------------------------------------------------------

const artifactStream = (collection: SharedArtifactCollection, artifactId: string) =>
	liveQueryStream((q) => q.from({ artifacts: collection }).where(({ artifacts }) => eq(artifacts.id, artifactId)))

type ArtifactRead = Stream.Success<ReturnType<typeof artifactStream>>

const SharedArtifactCollectionScopeMessage = UiSchema.TaggedEnum({
	ChangedArtifact: { read: opaque<ArtifactRead>() },
})

// The artifact from its share-link collection, then what its permission and storage allow: a stored file, the viewer, or
// the viewer with comments. Re-key it when `artifactId` or `shareKey` change.
const SharedArtifactCollectionScope = Html.component({
	name: 'SharedArtifactCollectionScope',
	props: Schema.Struct({
		artifactId: Schema.String,
		shareKey: Schema.String,
		permission: Schema.Literals(['view', 'comment']),
	}),
	model: Schema.Struct({
		collection: SharedArtifactCollectionSchema,
		// `null` until the live query reported: it was loading until then.
		read: Schema.NullOr(opaque<ArtifactRead>()),
	}),
	message: SharedArtifactCollectionScopeMessage,
	restore: false,
}).make({
	init: ($) => ({
		collection: createSharedArtifactCollection({ artifactId: $.props.artifactId, shareKey: $.props.shareKey }),
		read: null,
	}),
	update: {
		ChangedArtifact: ($, { read }) => $.evolve({ read }),
	},
	subscriptions: ({ model, props }) => [
		Subscription.make('shared-artifact-collection', collectionLeaseStream(model.collection)),
		Subscription.make('shared-artifact', [props.artifactId], ([artifactId]) =>
			artifactStream(model.collection, artifactId).pipe(
				Stream.map((read) => SharedArtifactCollectionScopeMessage.ChangedArtifact({ read })),
			),
		),
	],
	view: (h, { read }) => {
		const { artifactId, shareKey, permission } = h.props
		if (read === null || read.isLoading) {
			return SharedArtifactLoading(h)
		}
		const artifact = read.data?.[0]
		if (read.isError || !artifact) {
			return SharedArtifactUnavailable(h)
		}
		if (artifact.storage_type === 's3') {
			return SharedArtifactShell(h, {
				props: { title: artifact.file_name, permission: 'view' },
				slots: {
					content: SharedStoredFileViewer(h, {
						props: { artifactId, shareKey, fileName: artifact.file_name },
					}),
				},
			})
		}
		const content = { content: artifact.content, file_name: artifact.file_name }
		return permission === 'comment'
			? SharedArtifactCommentScope(h, { props: { artifact: content, artifactId, shareKey } })
			: SharedArtifactShell(h, {
					props: { title: artifact.file_name, permission: 'view' },
					slots: {
						content: SharedArtifactViewer(h, { props: { artifactId, artifact: content, review: null } }),
					},
				})
	},
})

// -- The route ----------------------------------------------------------------------------------------------------------

const OpenInNativeApp = Command.make(
	'app/shared-artifact/OpenInNativeApp',
	{ args: { target: Schema.String } },
	({ target }) => openInNativeApp(target).pipe(Effect.as(Component.noop)),
)

const ResolvedSharedArtifactMessage = UiSchema.TaggedEnum({
	ChangedHandoffInputs: { userId: Schema.NullOr(Schema.String), rawSearch: Schema.String },
})

// `useDeepLinkHandoff('nav/shared/artifacts/<id>', signedIn)`: a signed-in browser viewer is handed to the native app, once
// for each route and query. Re-key it with the viewer and the kind of resolution, as the route does.
const ResolvedSharedArtifact = Html.component({
	name: 'ResolvedSharedArtifact',
	props: Schema.Struct({
		artifactId: Schema.String,
		shareKey: Schema.optional(Schema.String),
		resolution: opaque<Resolution>(),
		signedIn: Schema.Boolean,
	}),
	model: Schema.Struct({ attemptedTarget: Schema.NullOr(Schema.String) }),
	message: ResolvedSharedArtifactMessage,
	restore: false,
}).make({
	init: () => ({ attemptedTarget: null }),
	update: {
		ChangedHandoffInputs: ($, { userId, rawSearch }) => {
			const target = planDeepLinkHandoff({
				path: `nav/shared/artifacts/${$.props.artifactId}`,
				deep: $.props.signedIn,
				rawSearch,
				userId,
				attemptedTarget: $.model.attemptedTarget,
			})
			return target === null
				? $.model
				: $.evolve({ attemptedTarget: target }).run(OpenInNativeApp.make({ target }))
		},
	},
	subscriptions: () => [
		Subscription.make(
			'deep-link-handoff',
			Stream.zipLatest(
				bridgeStream(AuthBridge).pipe(
					Stream.map(({ user }) => user?.id ?? null),
					Stream.changes,
				),
				routerStateStream((state) => state.location.searchStr),
			).pipe(
				Stream.map(([userId, rawSearch]) =>
					ResolvedSharedArtifactMessage.ChangedHandoffInputs({ userId, rawSearch }),
				),
			),
		),
	],
	view: (h) => {
		const { artifactId, shareKey, resolution } = h.props
		if (resolution.kind === 'authenticated') {
			return AuthenticatedDestination(h, {
				props: { taskId: resolution.taskId, artifactId: resolution.artifactId },
			})
		}
		if (resolution.kind === 'switch_organization') {
			return OrganizationSwitchDestination(h, {
				props: {
					workosOrganizationId: resolution.workosOrganizationId,
					taskId: resolution.taskId,
					artifactId: resolution.artifactId,
				},
			})
		}
		if (resolution.kind === 'public' && shareKey) {
			return SharedArtifactCollectionScope(h, {
				key: `${artifactId}:${hash(shareKey)}`,
				props: { artifactId, shareKey, permission: resolution.permission },
			})
		}
		return SharedArtifactUnavailable(h)
	},
})

const resolutionStream = (input: {
	readonly artifactId: string
	readonly shareKey: string | null
	readonly userId: string | null
	readonly isAuthLoading: boolean
}) =>
	apiQueryStream((api) => ({
		queryKey: [
			'shared-artifact-resolution',
			input.artifactId,
			input.shareKey === null ? null : hash(input.shareKey),
			input.userId,
		],
		queryFn: () =>
			api.client.public.artifacts.resolve({
				artifactId: input.artifactId,
				shareKey: input.shareKey ?? undefined,
			}),
		enabled: !input.isAuthLoading,
		retry: false,
	}))

type ResolutionRead = Stream.Success<ReturnType<typeof resolutionStream>>

export const SharedArtifactRouteMessage = UiSchema.TaggedEnum({
	ChangedAuth: { isAuthLoading: Schema.Boolean, userId: Schema.NullOr(Schema.String) },
	ChangedResolution: { resolution: opaque<ResolutionRead>() },
})

const authStateNow = () => {
	if (!hasBridge(AuthBridge)) {
		return { isAuthLoading: true, userId: null }
	}
	const { isLoading, user } = readBridge(AuthBridge)
	return { isAuthLoading: isLoading, userId: user?.id ?? null }
}

/**
 * The page a share link opens: resolves the link for the viewer, then shows the unavailable page, sends a signed-in
 * viewer to the artifact in its task, or shows the shared artifact. Draw it as
 * `SharedArtifactRoute(h, { props: { artifactId, shareKey } })` where the auth, API and router bridges are published.
 */
export const SharedArtifactRoute = Html.component({
	name: 'SharedArtifactRoute',
	props: Schema.Struct({ artifactId: Schema.String, shareKey: Schema.optional(Schema.String) }),
	model: Schema.Struct({
		isAuthLoading: Schema.Boolean,
		userId: Schema.NullOr(Schema.String),
		// `null` until the query reported: it was loading until then.
		resolution: Schema.NullOr(opaque<ResolutionRead>()),
	}),
	message: SharedArtifactRouteMessage,
	restore: false,
}).make({
	init: () => ({ ...authStateNow(), resolution: null }),
	update: {
		ChangedAuth: ($, { isAuthLoading, userId }) => $.evolve({ isAuthLoading, userId }),
		ChangedResolution: ($, { resolution }) => $.evolve({ resolution }),
	},
	subscriptions: ({ model, props }) => [
		Subscription.make(
			'auth',
			bridgeStream(AuthBridge).pipe(
				Stream.map(({ isLoading, user }) => ({ isAuthLoading: isLoading, userId: user?.id ?? null })),
				Stream.changesWith((a, b) => a.isAuthLoading === b.isAuthLoading && a.userId === b.userId),
				Stream.map((auth) => SharedArtifactRouteMessage.ChangedAuth(auth)),
			),
		),
		Subscription.make(
			'resolution',
			[props.artifactId, props.shareKey ?? null, model.userId, model.isAuthLoading],
			([artifactId, shareKey, userId, isAuthLoading]) =>
				resolutionStream({ artifactId, shareKey, userId, isAuthLoading }).pipe(
					Stream.map((resolution) => SharedArtifactRouteMessage.ChangedResolution({ resolution })),
				),
		),
	],
	view: (h, { isAuthLoading, userId, resolution }) => {
		if (isAuthLoading || resolution === null || resolution.isLoading) {
			return SharedArtifactLoading(h)
		}
		if (resolution.isError || !resolution.data) {
			return SharedArtifactUnavailable(h)
		}
		const handoffKey = userId ? `${userId}:${resolution.data.kind}` : 'anonymous'
		return ResolvedSharedArtifact(h, {
			key: handoffKey,
			props: {
				artifactId: h.props.artifactId,
				shareKey: h.props.shareKey,
				resolution: resolution.data,
				signedIn: userId !== null,
			},
		})
	},
})

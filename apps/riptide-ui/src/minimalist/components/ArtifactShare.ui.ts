import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { ARTIFACT_PUBLIC_PERMISSIONS, effectivePublicPermission } from '@humanlayer/db/artifact-public-permission'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { zustandStream } from '@humanlayer/ui/effect-ui/store'
import { eq } from '@tanstack/db'
import { Effect, Schema, Stream } from 'effect'

import { syncLiveQueryStream } from '@/effect-ui/live-query.ui'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { optimisticMutation } from '@/hooks/useOptimisticMutation.ui'
import { type SharingActions, sharingActionsStream } from '@/hooks/useSharingActions.ui'
import { getArtifactSharingUrl } from '@/utils/artifact-links'

import { Menu, MenuItem, MenuLabel, MenuSeparator } from './Menu.ui'

const Permission = Schema.Literals(ARTIFACT_PUBLIC_PERMISSIONS)

const ACCESS: ReadonlyArray<{
	readonly value: typeof Permission.Type
	readonly label: string
	readonly detail: string
}> = [
	{ value: 'off', label: 'Only your organization', detail: 'People in the organization who can see the task' },
	{ value: 'view', label: 'Anyone with the link can view', detail: 'No sign-in needed' },
	{ value: 'comment', label: 'Anyone with the link can comment', detail: 'Their comments come back here' },
]

const CHANGE_FAILURE = 'Could not change who can open the link. The previous setting is back.'
const COPY_DONE = 'Link copied'
const COPY_FAILURE = 'Could not copy the link. Try again.'

// The artifact's metadata row, as the live query gave it (rows are interfaces with no Schema).
const artifactStream = (artifactId: string) =>
	syncLiveQueryStream((q, { artifactsMetadataCollection }) =>
		q.from({ artifact: artifactsMetadataCollection }).where(({ artifact }) => eq(artifact.id, artifactId)),
	).pipe(Stream.map((read) => read.data?.[0] ?? null))

type ArtifactRow = NonNullable<Stream.Success<ReturnType<typeof artifactStream>>>

export const ArtifactShareProps = Schema.Struct({ artifactId: Schema.String, taskId: Schema.String })
export type ArtifactShareProps = typeof ArtifactShareProps.Type

// The parent shows these as toasts.
export const ArtifactShareEvents = UiSchema.TaggedEnum({ RequestedToast: { text: Schema.String } })

export const ArtifactShareModel = Schema.Struct({
	open: Schema.Boolean,
	row: Schema.NullOr(opaque<ArtifactRow>()),
	publicLinksAllowed: Schema.Boolean,
	// `useSharingActions()`: null until the sync context is published.
	actions: Schema.NullOr(opaque<SharingActions>()),
	// The permission mutation is running.
	pending: Schema.Boolean,
})

export const ArtifactShareMessage = UiSchema.TaggedEnum({
	ChangedArtifact: { row: Schema.NullOr(opaque<ArtifactRow>()) },
	ChangedPublicLinksAllowed: { allowed: Schema.Boolean },
	ChangedSharingActions: { actions: opaque<SharingActions>() },
	ClickedShare: {},
	RequestedCloseMenu: {},
	PickedPermission: { permission: Permission },
	PickedCopyLink: { url: Schema.NullOr(Schema.String) },
	SucceededChangePermission: {},
	FailedChangePermission: {},
	SucceededCopyLink: {},
	FailedCopyLink: {},
})

const ChangePermission = Command.make(
	'app/minimalist/ChangeArtifactPublicPermission',
	{ args: { actions: opaque<SharingActions>(), artifactId: Schema.String, permission: Permission } },
	({ actions, artifactId, permission }) =>
		optimisticMutation(actions.updateArtifactSharing, { artifactId, permission }).pipe(
			Effect.match({
				onSuccess: () => ArtifactShareMessage.SucceededChangePermission(),
				onFailure: () => ArtifactShareMessage.FailedChangePermission(),
			}),
		),
)

const CopyLink = Command.make('app/minimalist/CopyArtifactLink', { args: { url: Schema.String } }, ({ url }) =>
	Effect.tryPromise(() => navigator.clipboard.writeText(url)).pipe(
		Effect.match({
			onSuccess: () => ArtifactShareMessage.SucceededCopyLink(),
			onFailure: () => ArtifactShareMessage.FailedCopyLink(),
		}),
	),
)

/**
 * Who can open the artifact's link, and the link itself: a Share button and the menu it opens.
 *   ArtifactShare(h, { props: { artifactId, taskId }, onEmit: { RequestedToast: ({ text }) => ... } })
 * Draws nothing until the artifact's row has synced.
 */
export const ArtifactShare = Html.component({
	name: 'ArtifactShare',
	props: ArtifactShareProps,
	model: ArtifactShareModel,
	message: ArtifactShareMessage,
	events: ArtifactShareEvents,
}).make({
	init: () => ({
		open: false,
		row: null,
		publicLinksAllowed: useSettingsStore.getState().orgSettings.enableCreatingPubliclyShareableLinks,
		actions: null,
		pending: false,
	}),
	update: {
		ChangedArtifact: ($, { row }) => $.evolve({ row }),
		ChangedPublicLinksAllowed: ($, { allowed }) => $.evolve({ publicLinksAllowed: allowed }),
		ChangedSharingActions: ($, { actions }) => $.evolve({ actions }),
		ClickedShare: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		PickedPermission: ($, { permission }) => {
			const { row, actions, publicLinksAllowed, pending } = $.model
			if (row === null || actions === null || pending) {
				return $.model
			}
			if (permission === effectivePublicPermission(row, { publicLinksAllowed })) {
				return $.model
			}
			return $.evolve({ pending: true }).run(
				ChangePermission.make({ actions, artifactId: $.props.artifactId, permission }),
			)
		},
		PickedCopyLink: ($, { url }) => {
			const next = $.evolve({ open: false })
			return url === null ? next : next.run(CopyLink.make({ url }))
		},
		SucceededChangePermission: ($) => $.evolve({ pending: false }),
		FailedChangePermission: ($) =>
			$.evolve({ pending: false }).emit(ArtifactShareEvents.RequestedToast({ text: CHANGE_FAILURE })),
		SucceededCopyLink: ($) => $.emit(ArtifactShareEvents.RequestedToast({ text: COPY_DONE })),
		FailedCopyLink: ($) => $.emit(ArtifactShareEvents.RequestedToast({ text: COPY_FAILURE })),
	},
	subscriptions: ({ props }) => [
		Subscription.make('artifact', [props.artifactId], ([artifactId]) =>
			artifactStream(artifactId).pipe(Stream.map((row) => ArtifactShareMessage.ChangedArtifact({ row }))),
		),
		Subscription.make(
			'public-links-allowed',
			zustandStream(useSettingsStore, (state) => state.orgSettings.enableCreatingPubliclyShareableLinks).pipe(
				Stream.map((allowed) => ArtifactShareMessage.ChangedPublicLinksAllowed({ allowed })),
			),
		),
		Subscription.make(
			'sharing-actions',
			sharingActionsStream().pipe(
				Stream.map((actions) => ArtifactShareMessage.ChangedSharingActions({ actions })),
			),
		),
	],
	view: (h, model) => {
		const { row, publicLinksAllowed, pending } = model
		if (row === null) {
			return h.text('')
		}
		const { artifactId, taskId } = h.props
		const anchorId = h.id('artifact-share')
		const permission = effectivePublicPermission(row, { publicLinksAllowed })
		const url = getArtifactSharingUrl(taskId, artifactId, permission, row.share_key)
		// The wrapper is `display: contents`: React drew the button and its menu as two siblings, and a component's view is one node.
		return h.div.style({ display: 'contents' }).children(
			h.button
				.attrs({ type: 'button', id: anchorId })
				.class('btn ghost sm')
				.on('click', ArtifactShareMessage.ClickedShare())
				.children('Share'),
			Menu(h, {
				props: { anchorId, open: model.open, placement: 'below-end', width: 290 },
				onEmit: { RequestedClose: () => ArtifactShareMessage.RequestedCloseMenu() },
				slots: {
					body: [
						MenuLabel(h).key('label').children('Who can open the link'),
						...ACCESS.map((option) =>
							MenuItem(h, {
								label: option.label,
								detail: option.detail,
								checked: permission === option.value,
								disabled: pending || (option.value !== 'off' && !publicLinksAllowed),
								onSelect: ArtifactShareMessage.PickedPermission({ permission: option.value }),
							}).key(option.value),
						),
						publicLinksAllowed
							? null
							: h.div
									.key('note')
									.class('note')
									.children('An admin turned off public links for this organization.'),
						MenuSeparator(h).key('separator'),
						MenuItem(h, {
							label: 'Copy link',
							disabled: !url,
							onSelect: ArtifactShareMessage.PickedCopyLink({ url }),
						}).key('copy-link'),
					],
				},
			}),
		)
	},
})

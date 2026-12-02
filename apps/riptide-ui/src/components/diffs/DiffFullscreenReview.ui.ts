import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { heldStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Schema } from 'effect'

import { TaskDiffVisibilityStoreProvider } from '@/components/diffs/TaskDiffScope.ui'
import { hotkeyScopeStream } from '@/effect-ui/hotkeys.ui'
import type { TaskDiffReviewModel } from '@/hooks/diffs/useTaskDiffReviewModel.ui'
import { HOTKEY_SCOPES } from '@/hooks/hotkeys/scopes'
import { FOCUSED_AREAS } from '@/hooks/stores/focus-areas'
import { useTaskDiffReviewStore } from '@/hooks/stores/taskDiffReviewStore'

import type { DiffFeedbackDeliveryTarget } from './delivery/use-diff-feedback-delivery.ui'
import { TaskDiffReviewWorkspace } from './TaskDiffReviewWorkspace.ui'

export const DiffFullscreenReviewProps = Schema.Struct({
	model: opaque<TaskDiffReviewModel>(),
	deliveryTarget: Schema.optional(opaque<DiffFeedbackDeliveryTarget>()),
})

const DiffFullscreenReviewMessage = UiSchema.TaggedEnum({
	// The dialog's `cancel` (Escape), the workspace's close button and its fullscreen toggle: all of them leave fullscreen.
	RequestedCloseFullscreen: {},
})

const CloseFullscreen = Command.make(
	'app/diffs/CloseFullscreenReview',
	{ args: { model: opaque<TaskDiffReviewModel>() } },
	({ model }) =>
		Effect.sync(() => {
			model.closeFullscreen()
		}).pipe(Effect.as(Component.noop)),
)

// The dialog ref: shows the dialog as a modal and tells the store while it is open. `showModal` otherwise focuses the first
// tree row and steals the initial keyboard owner from the center editor.
const ShowFullscreenDialog = Mount.makeStream('ShowFullscreenDialog', {}, (dialog: HTMLDialogElement) =>
	heldStream({
		hold: () => {
			if (!dialog.open) {
				dialog.showModal()
				dialog
					.querySelector<HTMLElement>('[data-fullscreen-diff-pane="editor"]')
					?.focus({ preventScroll: true })
			}
			useTaskDiffReviewStore.getState().setFullscreenDialogOpen(true)
			return () => useTaskDiffReviewStore.getState().setFullscreenDialogOpen(false)
		},
	}),
)

/**
 * The fullscreen task diff review: a modal `<dialog>` over the page holding the workspace with its file tree. Its hotkey
 * scope is active while the model's active presentation is fullscreen. Read the task's visibility store from the nearest
 * `TaskDiffVisibilityStoreProvider`. Draw it as `DiffFullscreenReview(h, { props: { model, deliveryTarget? } })`.
 */
export const DiffFullscreenReview = Html.component({
	name: 'DiffFullscreenReview',
	props: DiffFullscreenReviewProps,
	model: Schema.Struct({}),
	message: DiffFullscreenReviewMessage,
	reads: { visibility: TaskDiffVisibilityStoreProvider },
	restore: false,
}).make({
	init: () => ({}),
	update: {
		RequestedCloseFullscreen: ($) => $.run(CloseFullscreen.make({ model: $.props.model })),
	},
	subscriptions: ({ props }) => [
		props.model.activePresentation === 'fullscreen' &&
			Subscription.make(
				'fullscreen-scope',
				hotkeyScopeStream({
					scope: HOTKEY_SCOPES.DIFF_FULLSCREEN,
					rootScopeDisabled: true,
					componentName: 'DiffFullscreenReview',
				}),
			),
	],
	view: (h) => {
		const { model, deliveryTarget } = h.props
		const close = () => DiffFullscreenReviewMessage.RequestedCloseFullscreen()
		return (
			h.dialog
				.attrs({
					'data-focus-area': FOCUSED_AREAS.RIGHT_PANE,
					'data-right-pane-focus-surface': 'fullscreen',
					'aria-label': 'Fullscreen task diff review',
				})
				.attr('data-diff-review-root', '')
				.attr('tabindex', '-1')
				// Native drag regions on the covered page still participate in window hit testing. Exclude the review surface so
				// its controls receive clicks.
				.class(
					'fixed inset-0 z-[60] m-0 flex h-auto max-h-none w-auto max-w-none min-h-0 min-w-0 border-0 bg-background p-0 text-foreground [-webkit-app-region:no-drag]',
				)
				.on('cancel', close, { preventDefault: 'always' })
				.onMount(ShowFullscreenDialog())
				.children(
					TaskDiffReviewWorkspace(h, {
						props: {
							model,
							visibilityStore: h.reads.visibility,
							isFullscreen: true,
							showFileTree: true,
							deliveryTarget,
						},
						onEmit: { RequestedClose: close, RequestedToggleFullscreen: close },
					}),
				)
		)
	},
})

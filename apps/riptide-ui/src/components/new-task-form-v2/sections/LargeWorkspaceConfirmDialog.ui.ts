import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Schema } from 'effect'

export const LargeWorkspaceConfirmDialogProps = Schema.Struct({
	open: Schema.Boolean,
	repoCount: Schema.Number,
})

export const LargeWorkspaceConfirmDialogEvents = UiSchema.TaggedEnum({
	AllowedThisTime: {},
	AlwaysAllowed: {},
	Cancelled: {},
})

const LargeWorkspaceConfirmDialogMessage = UiSchema.TaggedEnum({
	ClickedAllowThisTime: {},
	ClickedAlwaysAllow: {},
	ClickedCancel: {},
})

export const LargeWorkspaceConfirmDialog = Html.component({
	name: 'LargeWorkspaceConfirmDialog',
	props: LargeWorkspaceConfirmDialogProps,
	model: Schema.Struct({}),
	message: LargeWorkspaceConfirmDialogMessage,
	events: LargeWorkspaceConfirmDialogEvents,
}).make({
	init: () => ({}),
	update: {
		ClickedAllowThisTime: ($) => $.emit(LargeWorkspaceConfirmDialogEvents.AllowedThisTime()),
		ClickedAlwaysAllow: ($) => $.emit(LargeWorkspaceConfirmDialogEvents.AlwaysAllowed()),
		ClickedCancel: ($) => $.emit(LargeWorkspaceConfirmDialogEvents.Cancelled()),
	},
	view: (h) => {
		const { open, repoCount } = h.props
		// A view returns one node: the closed state is an empty box-less element where React rendered null.
		if (!open) {
			return h.div.class('contents')
		}

		return h.div.class('fixed inset-0 z-50 flex items-center justify-center bg-black/50').children(
			h.div.class('bg-background rounded-lg border shadow-lg p-6 max-w-md w-full mx-4 space-y-4').children(
				h.div
					.class('space-y-2')
					.children(
						h.h3.class('text-base font-semibold').children(`Create ${repoCount} worktrees?`),
						h.p
							.class('text-sm text-muted-foreground')
							.children(
								`This workspace config has ${repoCount} repos. Creating worktrees for all of them may take a moment. Consider using `,
								h.strong.children('Later'),
								' to defer repo selection until after planning.',
							),
					),
				h.div.class('flex flex-col gap-2').children(
					Button(h, { class: 'w-full', size: 'sm' })
						.on('click', () => LargeWorkspaceConfirmDialogMessage.ClickedAlwaysAllow())
						.children('Always allow'),
					Button(h, { variant: 'outline', class: 'w-full', size: 'sm' })
						.on('click', () => LargeWorkspaceConfirmDialogMessage.ClickedAllowThisTime())
						.children('Allow this time'),
					Button(h, { variant: 'ghost', class: 'w-full', size: 'sm' })
						.on('click', () => LargeWorkspaceConfirmDialogMessage.ClickedCancel())
						.children('Cancel'),
				),
			),
		)
	},
})

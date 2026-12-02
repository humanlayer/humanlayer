import { Command, Component, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Card } from '@humanlayer/ui/components/card.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Effect, Schema } from 'effect'

import { navigate, readRouter } from '@/effect-ui/router.ui'
import { buildDesktopDeepLink } from '@/lib/deep-link'

const TaskDeepLinkMessage = UiSchema.TaggedEnum({
	CompletedWaitForDeepLink: {},
})

// `Route.useParams().taskId`, read once: the React effect captured it on mount.
const taskIdOf = (): string => {
	// SAFETY: this route's only path param is `taskId`, a string.
	const params = readRouter().state.matches.at(-1)?.params as Readonly<Record<string, string>> | undefined
	return params?.taskId ?? ''
}

// If the native app handles the protocol it opens; if not, the browser ignores it and the user stays here.
const OpenDeepLink = Command.make('cloud/deep/OpenDeepLink', { args: { taskId: Schema.String } }, ({ taskId }) =>
	Effect.sync(() => {
		window.location.href = buildDesktopDeepLink(`/tasks/${taskId}`)
	}).pipe(Effect.as(Component.noop)),
)

const WaitForDeepLink = Command.make('cloud/deep/WaitForDeepLink', { args: {} }, () =>
	Effect.sleep('2 seconds').pipe(Effect.as(TaskDeepLinkMessage.CompletedWaitForDeepLink())),
)

const NavigateToArtifacts = Command.make(
	'cloud/deep/NavigateToArtifacts',
	{ args: { taskId: Schema.String } },
	({ taskId }) => navigate({ to: '/tasks/$taskId/artifacts', params: { taskId } }).pipe(Effect.as(Component.noop)),
)

// The `/deep/tasks/$taskId` page: tries the desktop app's deep link; if the page is still here two seconds later,
// continues to the task's artifacts in the browser.
export const DeepTasksTaskIdRoute = Html.component({
	name: 'DeepTasksTaskIdRoute',
	props: Schema.Struct({}),
	model: Schema.Struct({ taskId: Schema.String, isAttemptingDeepLink: Schema.Boolean }),
	message: TaskDeepLinkMessage,
	restore: false,
}).make({
	init: ($) => {
		const taskId = taskIdOf()
		return $.set({ taskId, isAttemptingDeepLink: true }).run(
			OpenDeepLink.make({ taskId }),
			WaitForDeepLink.make({}),
		)
	},
	update: {
		CompletedWaitForDeepLink: ($) =>
			$.evolve({ isAttemptingDeepLink: false }).run(NavigateToArtifacts.make({ taskId: $.model.taskId })),
	},
	view: (h, model) =>
		// The attempt is over once navigate() runs: the page unmounts right after.
		model.isAttemptingDeepLink
			? h.div.class('flex items-center justify-center h-full').children(
					Card(h, { class: 'p-8 text-center max-w-md' }).children(
						SyncGridAnimation(h, {
							variant: 'snake',
							speed: 120,
							class: 'w-12 mx-auto text-muted-foreground mb-4',
						}),
						h.h2.class('font-mono uppercase tracking-wider mb-2').children('Opening in HumanLayer...'),
						h.p
							.class('text-sm text-muted-foreground')
							.children(
								"If the app doesn't open, you'll be redirected to view this task in the browser.",
							),
					),
				)
			: h.text(''),
})

import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import * as Sentry from '@sentry/react'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'

type OrgSettings = RiptideApiOutputs['auth']['admin']['organizations']['settings']['get']

const TaskSharingSectionMessage = UiSchema.TaggedEnum({
	ChangedOrgSettings: { settings: opaque<QueryObserverResult<OrgSettings>>() },
	ToggledDefaultShareLevel: { checked: Schema.Boolean },
	SucceededUpdate: {},
	FailedUpdate: {},
})

type Message = typeof TaskSharingSectionMessage.Type

const failureMessageOf = (error: unknown) =>
	error instanceof Error ? error.message : 'Failed to update task sharing settings'

// The mutation's onSuccess / onError: a toast (and Sentry on failure); the refetch is `RefetchOrgSettings`.
const UpdateOrgSettings = Command.make(
	'cloud/settings/UpdateTaskSharingSettings',
	{ args: { defaultTaskShareLevel: Schema.Literals(['edit', 'read']) } },
	(input) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.auth.admin.organizations.settings.set.mutationOptions(), input),
		).pipe(
			Effect.tap(() => Effect.sync(() => toast.success('Task sharing settings updated'))),
			Effect.tapError((error: unknown) =>
				Effect.sync(() => {
					Sentry.captureException(
						error instanceof Error ? error : new Error('Failed to update task sharing settings'),
						{ tags: { action: 'update_task_sharing_settings' } },
					)
					toast.error(failureMessageOf(error))
				}),
			),
			Effect.match({
				onSuccess: (): Message => TaskSharingSectionMessage.SucceededUpdate(),
				onFailure: (): Message => TaskSharingSectionMessage.FailedUpdate(),
			}),
		),
)

// `void orgSettingsQuery.refetch()`.
const RefetchOrgSettings = Command.make('cloud/settings/RefetchTaskSharingSettings', {}, () =>
	Effect.tryPromise(() =>
		readQueryClient().refetchQueries({
			queryKey: readApi().queryClient.auth.admin.organizations.settings.get.queryKey({ input: {} }),
		}),
	).pipe(Effect.ignore, Effect.as(Component.noop)),
)

// `TaskSharingSection(h, { props: {} })`.
export const TaskSharingSection = Html.component({
	name: 'TaskSharingSection',
	model: Schema.Struct({
		// `useQuery(settings.get)`: null until the observer has reported, as the hook's first render was loading.
		settings: Schema.NullOr(opaque<QueryObserverResult<OrgSettings>>()),
		isPending: Schema.Boolean,
	}),
	message: TaskSharingSectionMessage,
}).make({
	init: () => ({ settings: null, isPending: false }),
	update: {
		ChangedOrgSettings: ($, { settings }) => $.evolve({ settings }),
		ToggledDefaultShareLevel: ($, { checked }) =>
			$.evolve({ isPending: true }).run(
				UpdateOrgSettings.make({ defaultTaskShareLevel: checked ? 'edit' : 'read' }),
			),
		SucceededUpdate: ($) => $.evolve({ isPending: false }).run(RefetchOrgSettings.make({})),
		FailedUpdate: ($) => $.evolve({ isPending: false }),
	},
	subscriptions: () => [
		Subscription.make(
			'org-settings',
			apiQueryStream((api) =>
				api.queryClient.auth.admin.organizations.settings.get.queryOptions({
					input: {},
					refetchInterval: 10_000,
				}),
			).pipe(Stream.map((settings) => TaskSharingSectionMessage.ChangedOrgSettings({ settings }))),
		),
	],
	view: (h, model) =>
		h.section.children(
			h.div
				.class('mb-4')
				.children(
					h.h2.class('text-base font-semibold').children('Task Sharing'),
					h.p
						.class('text-sm text-muted-foreground')
						.children('Control how new tasks are shared with everyone in your organization.'),
				),
			h.div.class('space-y-2').children(
				h.div.class('grid grid-cols-[auto_12rem_1fr] gap-x-4 items-start py-2').children(
					Switch(h, {
						checked: model.settings?.data?.defaultTaskShareLevel === 'edit',
						onCheckedChange: (checked) => TaskSharingSectionMessage.ToggledDefaultShareLevel({ checked }),
						disabled: model.settings === null || model.settings.isLoading || model.isPending,
						class: 'mt-0.5',
					}).attr('id', 'default-task-share-level'),
					Label(h, { class: 'cursor-pointer text-sm font-medium' })
						.attr('for', 'default-task-share-level')
						.children('Allow org members to edit shared tasks by default'),
					h.div
						.class('space-y-2 text-sm text-muted-foreground')
						.children(
							h.p.children(
								'When enabled, new tasks are shared at edit instead of read, so members can create their own sessions and modify artifacts without the owner granting access first.',
							),
							h.p.children(
								"When disabled, new tasks stay shared at read, matching today's behavior. Owners can still change sharing on any individual task.",
							),
						),
				),
			),
		),
})

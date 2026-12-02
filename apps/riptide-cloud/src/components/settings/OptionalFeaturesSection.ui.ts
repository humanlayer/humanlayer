import { Command, Subscription, UiSchema, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import { Label } from '@humanlayer/ui/components/label.ui'
import { MultiplayerPromptingEnableDialog } from '@humanlayer/ui/components/multiplayer-prompting-enable-dialog.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { isDefinedError } from '@orpc/client'
import * as Sentry from '@sentry/react'
import type { QueryObserverResult } from '@tanstack/query-core'
import { Effect, Schema, Stream } from 'effect'
import { toast } from 'sonner'

import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { type UserInfoState, userInfoStream } from '@/hooks/useUserInfo.ui'

type OrgSettings = RiptideApiOutputs['auth']['admin']['organizations']['settings']['get']

const UpdateVariables = Schema.Struct({
	multiplayerPromptingEnabled: Schema.optional(Schema.Boolean),
	experimentalSubagentsEnabled: Schema.optional(Schema.Boolean),
	enableCreatingPubliclyShareableLinks: Schema.optional(Schema.Boolean),
	accessRequestsEnabled: Schema.optional(Schema.Boolean),
	commitTrackingEnabled: Schema.optional(Schema.Boolean),
	prTrackingEnabled: Schema.optional(Schema.Boolean),
	advancedMetricsVisibleToAllMembers: Schema.optional(Schema.Boolean),
})

const OptionalFeaturesSectionMessage = UiSchema.TaggedEnum({
	ChangedOrgSettings: { settings: opaque<QueryObserverResult<OrgSettings>>() },
	ChangedUserInfo: { userInfo: opaque<UserInfoState>() },
	ToggledMultiplayerPrompting: { checked: Schema.Boolean },
	RequestedUpdate: { variables: UpdateVariables },
	ConfirmedMultiplayerPrompting: {},
	ChangedMultiplayerDialog: { open: Schema.Boolean },
	SucceededUpdate: { closeDialog: Schema.Boolean },
	FailedUpdate: {},
})

type Message = typeof OptionalFeaturesSectionMessage.Type

// The mutation with its onSuccess / onError: a toast, the settings refetch, the dialog close, the user-info refresh; Sentry and a toast on failure.
const UpdateOrgSettings = Command.make(
	'cloud/settings/UpdateOptionalFeatures',
	{ args: UpdateVariables.fields },
	(variables) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.auth.admin.organizations.settings.set.mutationOptions(), variables),
		).pipe(
			Effect.tap(() =>
				Effect.gen(function* () {
					yield* Effect.sync(() => toast.success('Feature settings updated'))
					const api = readApi().queryClient
					yield* Effect.tryPromise(() =>
						readQueryClient().refetchQueries({
							queryKey: api.auth.admin.organizations.settings.get.queryKey({ input: {} }),
						}),
					).pipe(Effect.ignore)
					if (
						variables.commitTrackingEnabled !== undefined ||
						variables.prTrackingEnabled !== undefined ||
						variables.advancedMetricsVisibleToAllMembers !== undefined
					) {
						// The dashboard's locked tabs and its route guard read auth.user.info (cached with staleTime: Infinity): refresh it so they unlock without a reload.
						yield* Effect.tryPromise(() =>
							readQueryClient().invalidateQueries({ queryKey: api.auth.user.info.key() }),
						).pipe(Effect.ignore)
					}
				}),
			),
			Effect.tapError((error) =>
				Effect.sync(() => {
					Sentry.captureException(
						error instanceof Error ? error : new Error('Failed to update feature settings'),
						{ tags: { action: 'update_org_settings' } },
					)
					toast.error(
						isDefinedError(error) && typeof error.data?.message === 'string'
							? error.data.message
							: 'Could not save settings. Your change was not applied.',
					)
				}),
			),
			Effect.match({
				onSuccess: (): Message =>
					OptionalFeaturesSectionMessage.SucceededUpdate({
						closeDialog: variables.multiplayerPromptingEnabled === true,
					}),
				onFailure: (): Message => OptionalFeaturesSectionMessage.FailedUpdate(),
			}),
		),
)

const FEATURE_ROW_CLASS = 'grid grid-cols-[auto_12rem_1fr] gap-x-4 items-start py-2'
const DESCRIPTION_CLASS = 'text-sm text-muted-foreground'
const WHAT_GETS_SENT_CLASS = 'cursor-help underline decoration-dotted underline-offset-2'

const featureRow = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly switch: View.Content<Msg>
		readonly label: string
		readonly description: View.Children<Msg>
	},
) =>
	h.div
		.class(FEATURE_ROW_CLASS)
		.children(
			input.switch,
			Label(h, { class: 'text-sm font-medium' }).children(input.label),
			h.p.class(DESCRIPTION_CLASS).children(input.description),
		)

const whatGetsSent = <Msg>(h: Html.H<Msg>, key: string, text: string) =>
	Tooltip(h, {
		key,
		props: {},
		view: (tooltip) =>
			TooltipTrigger(tooltip, h.button.attr('type', 'button').class(WHAT_GETS_SENT_CLASS)).children(
				'What gets sent',
				TooltipContent(h, tooltip, { class: 'max-w-xs', children: [text] }),
			),
	})

// `OptionalFeaturesSection(h, { props: {} })`.
export const OptionalFeaturesSection = Html.component({
	name: 'OptionalFeaturesSection',
	model: Schema.Struct({
		// `useQuery(settings.get)`: null until the observer has reported, as the hook's first render was loading.
		settings: Schema.NullOr(opaque<QueryObserverResult<OrgSettings>>()),
		userInfo: Schema.NullOr(opaque<UserInfoState>()),
		multiplayerPromptingDialogOpen: Schema.Boolean,
		isPending: Schema.Boolean,
	}),
	message: OptionalFeaturesSectionMessage,
}).make({
	init: () => ({ settings: null, userInfo: null, multiplayerPromptingDialogOpen: false, isPending: false }),
	update: {
		ChangedOrgSettings: ($, { settings }) => $.evolve({ settings }),
		ChangedUserInfo: ($, { userInfo }) => $.evolve({ userInfo }),
		ToggledMultiplayerPrompting: ($, { checked }) =>
			checked
				? $.evolve({ multiplayerPromptingDialogOpen: true })
				: $.evolve({ isPending: true }).run(UpdateOrgSettings.make({ multiplayerPromptingEnabled: false })),
		RequestedUpdate: ($, { variables }) => $.evolve({ isPending: true }).run(UpdateOrgSettings.make(variables)),
		ConfirmedMultiplayerPrompting: ($) =>
			$.evolve({ isPending: true }).run(UpdateOrgSettings.make({ multiplayerPromptingEnabled: true })),
		ChangedMultiplayerDialog: ($, { open }) => $.evolve({ multiplayerPromptingDialogOpen: open }),
		SucceededUpdate: ($, { closeDialog }) =>
			closeDialog
				? $.evolve({ isPending: false, multiplayerPromptingDialogOpen: false })
				: $.evolve({ isPending: false }),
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
			).pipe(Stream.map((settings) => OptionalFeaturesSectionMessage.ChangedOrgSettings({ settings }))),
		),
		Subscription.make(
			'user-info',
			userInfoStream().pipe(
				Stream.map((userInfo) => OptionalFeaturesSectionMessage.ChangedUserInfo({ userInfo })),
			),
		),
	],
	view: (h, model) => {
		const { settings, userInfo, multiplayerPromptingDialogOpen, isPending } = model
		const data = settings?.data
		const advancedMetricsAvailable = userInfo?.advancedMetricsAvailable ?? false
		const isLoading = settings === null || settings.isLoading
		const busy = isLoading || isPending

		const commitTrackingEnabled = data?.commitTrackingEnabled ?? false
		const prTrackingEnabled = data?.prTrackingEnabled ?? false
		const advancedMetricsVisibleToAllMembers = data?.advancedMetricsVisibleToAllMembers ?? false
		const showMetricsSwitches =
			advancedMetricsAvailable || commitTrackingEnabled || prTrackingEnabled || advancedMetricsVisibleToAllMembers

		const update = (variables: typeof UpdateVariables.Type) =>
			OptionalFeaturesSectionMessage.RequestedUpdate({ variables })

		return h.section.children(
			h.div
				.class('mb-4')
				.children(
					h.h2.class('text-base font-semibold').children('Optional features'),
					h.p
						.class(DESCRIPTION_CLASS)
						.children(
							'Enable or disable optional features for your organization. When disabled, users cannot enable these features in their settings.',
						),
				),
			h.div.class('space-y-2').children(
				featureRow(h, {
					switch: Switch(h, {
						checked: data?.multiplayerPromptingEnabled ?? false,
						onCheckedChange: (checked) =>
							OptionalFeaturesSectionMessage.ToggledMultiplayerPrompting({ checked }),
						disabled: busy,
						class: 'mt-0.5',
					}),
					label: 'Multiplayer prompting',
					description: [
						'Allow trusted teammates to send prompts to shared coding-agent sessions for an owner-approved window.',
					],
				}),
				featureRow(h, {
					switch: Switch(h, {
						checked: data?.experimentalSubagentsEnabled ?? true,
						onCheckedChange: (checked) => update({ experimentalSubagentsEnabled: checked }),
						disabled: busy,
						class: 'mt-0.5',
					}),
					label: 'HumanLayer Library Researcher',
					description: [
						'HumanLayer-managed context-efficient dependency & library search tool that delegates to a cloud-based agentic workflow.',
					],
				}),
				featureRow(h, {
					switch: Switch(h, {
						checked: data?.enableCreatingPubliclyShareableLinks ?? true,
						onCheckedChange: (checked) => update({ enableCreatingPubliclyShareableLinks: checked }),
						disabled: busy,
						class: 'mt-0.5',
					}),
					label: 'Public shareable links',
					description: [
						'Allow users to create publicly shareable links to artifacts. When disabled, existing share links are revoked and users cannot create new ones.',
					],
				}),
				featureRow(h, {
					switch: Switch(h, {
						checked: data?.accessRequestsEnabled ?? true,
						onCheckedChange: (checked) => update({ accessRequestsEnabled: checked }),
						disabled: busy,
						class: 'mt-0.5',
					}),
					label: 'Access requests',
					description: [
						'Allow non-members to request access to artifacts in this organization. When disabled, visitors to artifact URLs see "Not Found" instead of a Request Access screen, hiding the organization\'s existence from outsiders.',
					],
				}),
				showMetricsSwitches
					? featureRow(h, {
							switch: Switch(h, {
								checked: commitTrackingEnabled,
								onCheckedChange: (checked) => update({ commitTrackingEnabled: checked }),
								disabled: busy || (!advancedMetricsAvailable && !commitTrackingEnabled),
								class: 'mt-0.5',
							}),
							label: 'Commit tracking',
							description: [
								"Attribute agent commits to sessions for Advanced metrics: cost per commit and per 1,000 lines changed. Metadata only — no source code leaves a member's machine. Covers every member unless excluded in the Users panel. ",
								whatGetsSent(
									h,
									'commit-tracking-tooltip',
									'Commits attributed to an agent send their message and changed file paths. Commits with no agent attribution send only the sha, repository, timestamp, and line counts — no message, author, branch, or file paths. Turning this on or off reaches a member the next time their daemon starts or runs a session, and within a day either way.',
								),
							],
						})
					: undefined,
				showMetricsSwitches
					? featureRow(h, {
							switch: Switch(h, {
								checked: prTrackingEnabled,
								onCheckedChange: (checked) => update({ prTrackingEnabled: checked }),
								disabled:
									busy ||
									(!advancedMetricsAvailable && !prTrackingEnabled) ||
									(!commitTrackingEnabled && !prTrackingEnabled),
								class: 'mt-0.5',
							}),
							label: 'Pull request tracking',
							description: [
								'Adds cost per merged pull request to Advanced metrics, for branches your sessions committed on. Needs commit tracking on and the HumanLayer GitHub App installed. ',
								whatGetsSent(
									h,
									'pr-tracking-tooltip',
									"Nothing beyond commit tracking leaves a member's machine. HumanLayer reads the pull request's number, title, state, author, and timestamps from GitHub and matches its branch to the sessions whose commits are on it.",
								),
							],
						})
					: undefined,
				showMetricsSwitches
					? featureRow(h, {
							switch: Switch(h, {
								checked: advancedMetricsVisibleToAllMembers,
								onCheckedChange: (checked) => update({ advancedMetricsVisibleToAllMembers: checked }),
								disabled: busy || (!advancedMetricsAvailable && !advancedMetricsVisibleToAllMembers),
								class: 'mt-0.5',
							}),
							label: 'Advanced metrics for everyone',
							description: [
								'Let every member open Advanced metrics, not just admins. The page names individual members alongside what they spend and what they ship, so everyone would see that about everyone else. Admins keep access either way.',
							],
						})
					: undefined,
			),
			MultiplayerPromptingEnableDialog(h, {
				key: 'multiplayer-prompting-dialog',
				props: { open: multiplayerPromptingDialogOpen, isPending },
				onEmit: {
					Confirmed: () => OptionalFeaturesSectionMessage.ConfirmedMultiplayerPrompting(),
					RequestedClose: () => OptionalFeaturesSectionMessage.ChangedMultiplayerDialog({ open: false }),
				},
			}),
		)
	},
})

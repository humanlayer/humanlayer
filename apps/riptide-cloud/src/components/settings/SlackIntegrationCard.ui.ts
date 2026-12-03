import { Command, Component, Subscription, UiSchema, Validation } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { RiptideApiOutputs } from '@humanlayer/riptide-api-contract/contract-router'
import {
	Avatar,
	AvatarFallback,
	AvatarGroup,
	AvatarGroupCount,
	AvatarImage,
	AvatarRoot,
} from '@humanlayer/ui/components/avatar.ui'
import { Badge } from '@humanlayer/ui/components/badge.ui'
import { Button } from '@humanlayer/ui/components/button.ui'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import {
	Command as CommandPalette,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandRoot,
} from '@humanlayer/ui/components/command.ui'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@humanlayer/ui/components/dialog.ui'
import { Field, FieldError, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Popover, PopoverContent, PopoverTrigger } from '@humanlayer/ui/components/popover.ui'
import { Switch } from '@humanlayer/ui/components/switch.ui'
import { Tooltip, TooltipContent, TooltipSpanTrigger, TooltipTrigger } from '@humanlayer/ui/components/tooltip.ui'
import { UserMultiSelect } from '@humanlayer/ui/components/user-multi-select.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import * as Sentry from '@sentry/react'
import type { QueryKey, QueryObserverResult } from '@tanstack/query-core'
import { Effect, Option, Predicate, Schema, Stream } from 'effect'
import {
	Bell,
	BellOff,
	Check,
	ChevronsUpDown,
	CircleAlert,
	CircleCheckBig,
	ExternalLink,
	Info,
	Link2,
	Pencil,
	Plus,
	RefreshCw,
	Trash2,
} from 'lucide'
import { toast } from 'sonner'

import { apiQueryStream, mutate, readApi, readQueryClient } from '@/effect-ui/query.ui'
import { navigate, searchParamStream } from '@/effect-ui/router.ui'
import { type OrgMembersState, memberFor, orgMembersStream } from '@/hooks/useOrgMembers.ui'

export type SlackEventType = 'design-discussion' | 'design-prd' | 'design-tdd' | 'structure-outline' | 'comment'

export const slackEventTypes: { value: SlackEventType; label: string }[] = [
	{ value: 'design-discussion', label: 'Design discussion created' },
	{ value: 'design-prd', label: 'PRD created' },
	{ value: 'design-tdd', label: 'TDD created' },
	{ value: 'structure-outline', label: 'Outline created' },
	{ value: 'comment', label: 'Comment created' },
]

interface SlackAutomationFormValues {
	name: string
	channelId: string
	eventTypes: SlackEventType[]
	ownerUserIds: string[]
	enabled: boolean
}

export const defaultSlackAutomationForm: SlackAutomationFormValues = {
	name: '',
	channelId: '',
	eventTypes: slackEventTypes.map((eventType) => eventType.value),
	ownerUserIds: [],
	enabled: true,
}

const SLACK_AUTOMATION_INTRO_DISMISSED_KEY = 'riptide-cloud.slackAutomationIntroDismissed'
export const SLACK_INTEGRATION_DOCS_URL = 'https://docs.humanlayer.com/guide/slack-integration'

export function uniqueSlackChannels<T extends { id: string }>(channels: T[]): T[] {
	const seen = new Set<string>()
	return channels.filter((channel) => {
		if (seen.has(channel.id)) return false
		seen.add(channel.id)
		return true
	})
}

export function slackChannelPlaceholder(isLoading: boolean, isEmpty: boolean, isErrored: boolean): string {
	if (isLoading) return 'Loading...'
	if (isEmpty) return 'No channels found'
	if (isErrored) return 'Unable to load channels'
	return 'Choose channel'
}

export function formatSlackEventLabels(eventTypes: readonly SlackEventType[]): string[] {
	return eventTypes.map((eventType) => slackEventTypes.find((item) => item.value === eventType)?.label ?? eventType)
}

export function hasDismissedSlackAutomationIntro(): boolean {
	try {
		return window.localStorage.getItem(SLACK_AUTOMATION_INTRO_DISMISSED_KEY) === 'true'
	} catch {
		return true
	}
}

export function dismissSlackAutomationIntro() {
	try {
		window.localStorage.setItem(SLACK_AUTOMATION_INTRO_DISMISSED_KEY, 'true')
	} catch {
		// Ignore storage failures; closing the dialog should still work for the current session.
	}
}

type SlackOutputs = RiptideApiOutputs['integrations']['slack']
type OrgSettings = RiptideApiOutputs['auth']['admin']['organizations']['settings']['get']
type Api = ReturnType<typeof readApi>['queryClient']

const SlackEventTypeSchema = Schema.Literals([
	'design-discussion',
	'design-prd',
	'design-tdd',
	'structure-outline',
	'comment',
])

// Fails to compile if the schema drifts from the contract's event types.
const _eventTypesMatch: SlackEventType = '' as typeof SlackEventTypeSchema.Type
void _eventTypesMatch

// The zod schema's rules, by field. Errors show once a submit was tried (react-hook-form's default `onSubmit` mode,
// which then revalidates on change, as `reValidateMode: 'onChange'` set).
const AutomationValidation = Validation.make({
	// zod's `.trim().min(1)`: a name of blanks is empty.
	name: { required: 'Name is required', isEmpty: (name) => name.trim() === '' },
	channelId: { required: 'Choose a Slack channel' },
	eventTypes: { value: Schema.Array(SlackEventTypeSchema), required: 'Choose at least one event type' },
	ownerUserIds: { value: Schema.Array(Schema.String) },
	enabled: { value: Schema.Boolean },
})

const AutomationEditor = Schema.NullOr(
	Schema.Union([
		Schema.Struct({ mode: Schema.Literal('create') }),
		Schema.Struct({ mode: Schema.Literal('edit'), id: Schema.String }),
	]),
)

const AutomationInput = {
	name: Schema.String,
	channelId: Schema.String,
	channelName: Schema.String,
	channelIsPrivate: Schema.Boolean,
	eventTypes: Schema.Array(SlackEventTypeSchema),
	ownerUserIds: Schema.NullOr(Schema.Array(Schema.String)),
	enabled: Schema.Boolean,
}

const SlackIntegrationCardMessage = UiSchema.TaggedEnum({
	ChangedOrgSettings: { settings: opaque<QueryObserverResult<OrgSettings>>() },
	ChangedSlackStatus: { status: opaque<QueryObserverResult<SlackOutputs['getStatus']>>() },
	ChangedSlackChannels: { channels: opaque<QueryObserverResult<SlackOutputs['listChannels']>>() },
	ChangedSlackAutomations: { automations: opaque<QueryObserverResult<SlackOutputs['listAutomations']>>() },
	ChangedOrgMembers: { orgMembers: opaque<OrgMembersState>() },
	ReadSlackError: { slackError: Schema.NullOr(Schema.String) },
	OpenedAutomationIntro: {},
	ChangedIntroOpen: { open: Schema.Boolean },
	RequestedInstallUrl: {},
	ClickedCopyInstallUrl: {},
	RequestedDisconnect: {},
	ToggledSlackNotifications: { checked: Schema.Boolean },
	ChangedChannelPickerOpen: { open: Schema.Boolean },
	PickedChannel: { id: Schema.String },
	ClickedRefreshChannels: {},
	UpdatedName: { value: Schema.String },
	ToggledEventType: { value: SlackEventTypeSchema },
	ChangedOwners: { ids: Schema.Array(Schema.String) },
	ToggledEnabled: { checked: Schema.Boolean },
	ClickedCreateAutomation: {},
	ClickedEditAutomation: { id: Schema.String },
	ClickedCancelEditor: {},
	SubmittedForm: {},
	ClickedToggleAutomation: { id: Schema.String, enabled: Schema.Boolean },
	ClickedDeleteAutomation: { id: Schema.String },
	SettledInstallUrl: {},
	SettledDisconnect: {},
	SucceededCreateAutomation: {},
	FailedCreateAutomation: {},
	SucceededUpdateAutomation: {},
	FailedUpdateAutomation: {},
	SettledToggleAutomation: {},
	SettledDeleteAutomation: {},
	SettledOrgSettings: {},
})

type Message = typeof SlackIntegrationCardMessage.Type

const SlackStatusBadgeMessage = UiSchema.TaggedEnum({
	EnteredBadge: {},
	LeftBadge: {},
	ClickedDisconnect: {},
})

const SlackStatusBadgeEvents = UiSchema.TaggedEnum({
	Disconnected: {},
})

// `IntegrationStatusBadge`: the connected badge that turns into a "Disconnect?" button while hovered.
const SlackStatusBadge = Html.component({
	name: 'SlackStatusBadge',
	props: Schema.Struct({ isPending: Schema.Boolean }),
	model: Schema.Struct({ hovered: Schema.Boolean }),
	message: SlackStatusBadgeMessage,
	events: SlackStatusBadgeEvents,
}).make({
	init: () => ({ hovered: false }),
	update: {
		EnteredBadge: ($) => $.evolve({ hovered: true }),
		LeftBadge: ($) => $.evolve({ hovered: false }),
		ClickedDisconnect: ($) => $.emit(SlackStatusBadgeEvents.Disconnected()),
	},
	view: (h, model) =>
		h.props.isPending
			? Badge(h, { variant: 'secondary', class: 'gap-1' }).children('Disconnecting...')
			: h.div
					.on('mouseenter', SlackStatusBadgeMessage.EnteredBadge())
					.on('mouseleave', SlackStatusBadgeMessage.LeftBadge())
					.children(
						model.hovered
							? Badge(h, { variant: 'destructive', class: 'gap-1 cursor-pointer' })
									.on('click', SlackStatusBadgeMessage.ClickedDisconnect())
									.children('Disconnect?')
							: Badge(h, { variant: 'default', class: 'gap-1' }).children(
									Icon(h, 'CircleCheckBig', CircleCheckBig, { class: 'h-3 w-3' }),
									'Connected',
								),
					),
})

// The failure path every mutation's `onError` shared: report it, then toast its message.
const reportFailure = (error: Error, fallback: string, action: string) =>
	Effect.sync(() => {
		Sentry.captureException(error instanceof Error ? error : new Error(fallback), { tags: { action } })
		toast.error(error.message || fallback)
	})

// `void query.refetch()`: not awaited.
const refetchQuery = (select: (api: Api) => QueryKey) =>
	Effect.sync(() => {
		void readQueryClient().refetchQueries({ queryKey: select(readApi().queryClient) })
	})

const refetchStatus = refetchQuery((api) => api.integrations.slack.getStatus.queryKey({ input: {} }))
const refetchOrgSettings = refetchQuery((api) => api.auth.admin.organizations.settings.get.queryKey({ input: {} }))
const refetchAutomations = refetchQuery((api) => api.integrations.slack.listAutomations.queryKey({ input: {} }))

// The mount effect: a `slack_error` the install redirect left in the URL is toasted, then removed.
const ReportSlackError = Command.make(
	'cloud/settings/ReportSlackError',
	{ args: { slackError: Schema.String } },
	({ slackError }) =>
		Effect.sync(() => {
			if (slackError === 'auth_failed') {
				toast.error('Failed to connect Slack. Please check your Slack app configuration and try again.')
			} else if (slackError === 'invalid_link') {
				toast.error('Slack install link is invalid or expired. Please generate a new handoff URL.')
			} else {
				toast.error('Unable to connect Slack. Please try again.')
			}
		}).pipe(Effect.andThen(navigate({ to: '/settings', search: {} })), Effect.as(Component.noop)),
)

// Opens the intro dialog unless it was dismissed before (`showAutomationIntro`, and the effect on the connection).
const ShowAutomationIntro = Command.make('cloud/settings/ShowSlackAutomationIntro', {}, () =>
	Effect.sync((): Message | typeof Component.noop =>
		hasDismissedSlackAutomationIntro() ? Component.noop : SlackIntegrationCardMessage.OpenedAutomationIntro(),
	),
)

const DismissAutomationIntro = Command.make('cloud/settings/DismissSlackAutomationIntro', {}, () =>
	Effect.sync(() => dismissSlackAutomationIntro()).pipe(Effect.as(Component.noop)),
)

const ShowError = Command.make('cloud/settings/ShowSlackError', { args: { message: Schema.String } }, ({ message }) =>
	Effect.sync(() => toast.error(message)).pipe(Effect.as(Component.noop)),
)

// `createSlackInstallUrlMutation`: onSuccess leaves for Slack's consent page.
const CreateInstallUrl = Command.make('cloud/settings/CreateSlackInstallUrl', {}, () =>
	Effect.suspend(() => mutate(readApi().queryClient.integrations.slack.createInstallUrl.mutationOptions(), {})).pipe(
		Effect.tap(({ url }) =>
			Effect.sync(() => {
				window.location.href = url
			}),
		),
		Effect.tapError((error) => reportFailure(error, 'Failed to start Slack install', 'connect_slack')),
		Effect.match({
			onSuccess: (): Message => SlackIntegrationCardMessage.SettledInstallUrl(),
			onFailure: (): Message => SlackIntegrationCardMessage.SettledInstallUrl(),
		}),
	),
)

// `copySlackInstallUrl`: the handoff URL on the clipboard.
const CopyInstallUrl = Command.make('cloud/settings/CopySlackInstallUrl', {}, () =>
	Effect.tryPromise(async () => {
		const { url } = await readApi().client.integrations.slack.createInstallUrl({})
		await navigator.clipboard.writeText(url)
		toast.success('Slack install URL copied')
	}).pipe(
		Effect.tapError((error) => Effect.logError('Failed to copy Slack install URL:', error)),
		Effect.ignore,
		Effect.as(Component.noop),
	),
)

const DisconnectSlack = Command.make('cloud/settings/DisconnectSlack', {}, () =>
	Effect.suspend(() => mutate(readApi().queryClient.integrations.slack.disconnect.mutationOptions(), {})).pipe(
		Effect.tap(() =>
			Effect.sync(() => toast.success('Slack disconnected')).pipe(
				Effect.andThen(refetchStatus),
				Effect.andThen(refetchOrgSettings),
			),
		),
		Effect.tapError((error) => reportFailure(error, 'Failed to disconnect Slack', 'disconnect_slack')),
		Effect.match({
			onSuccess: (): Message => SlackIntegrationCardMessage.SettledDisconnect(),
			onFailure: (): Message => SlackIntegrationCardMessage.SettledDisconnect(),
		}),
	),
)

const CreateAutomation = Command.make('cloud/settings/CreateSlackAutomation', { args: AutomationInput }, (input) =>
	Effect.suspend(() =>
		mutate(readApi().queryClient.integrations.slack.createAutomation.mutationOptions(), {
			...input,
			eventTypes: [...input.eventTypes],
			ownerUserIds: input.ownerUserIds === null ? null : [...input.ownerUserIds],
		}),
	).pipe(
		Effect.tap(() =>
			Effect.sync(() => toast.success('Slack automation created')).pipe(Effect.andThen(refetchAutomations)),
		),
		Effect.tapError((error) =>
			reportFailure(error, 'Failed to create Slack automation', 'create_slack_automation'),
		),
		Effect.match({
			onSuccess: (): Message => SlackIntegrationCardMessage.SucceededCreateAutomation(),
			onFailure: (): Message => SlackIntegrationCardMessage.FailedCreateAutomation(),
		}),
	),
)

const UpdateAutomation = Command.make(
	'cloud/settings/UpdateSlackAutomation',
	{ args: { id: Schema.String, ...AutomationInput } },
	(input) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.integrations.slack.updateAutomation.mutationOptions(), {
				...input,
				eventTypes: [...input.eventTypes],
				ownerUserIds: input.ownerUserIds === null ? null : [...input.ownerUserIds],
			}),
		).pipe(
			Effect.tap(() =>
				Effect.sync(() => toast.success('Slack automation updated')).pipe(Effect.andThen(refetchAutomations)),
			),
			Effect.tapError((error) =>
				reportFailure(error, 'Failed to update Slack automation', 'update_slack_automation'),
			),
			Effect.match({
				onSuccess: (): Message => SlackIntegrationCardMessage.SucceededUpdateAutomation(),
				onFailure: (): Message => SlackIntegrationCardMessage.FailedUpdateAutomation(),
			}),
		),
)

// The bell: unlike the form save it only refetches on success, so it never resets or closes an open editor.
const ToggleAutomation = Command.make(
	'cloud/settings/ToggleSlackAutomation',
	{ args: { id: Schema.String, enabled: Schema.Boolean } },
	(input) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.integrations.slack.updateAutomation.mutationOptions(), input),
		).pipe(
			Effect.tap(() => refetchAutomations),
			Effect.tapError((error) =>
				reportFailure(error, 'Failed to update Slack automation', 'toggle_slack_automation'),
			),
			Effect.match({
				onSuccess: (): Message => SlackIntegrationCardMessage.SettledToggleAutomation(),
				onFailure: (): Message => SlackIntegrationCardMessage.SettledToggleAutomation(),
			}),
		),
)

const DeleteAutomation = Command.make(
	'cloud/settings/DeleteSlackAutomation',
	{ args: { id: Schema.String } },
	(input) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.integrations.slack.deleteAutomation.mutationOptions(), input),
		).pipe(
			Effect.tap(() =>
				Effect.sync(() => toast.success('Slack automation deleted')).pipe(Effect.andThen(refetchAutomations)),
			),
			Effect.tapError((error) =>
				reportFailure(error, 'Failed to delete Slack automation', 'delete_slack_automation'),
			),
			Effect.match({
				onSuccess: (): Message => SlackIntegrationCardMessage.SettledDeleteAutomation(),
				onFailure: (): Message => SlackIntegrationCardMessage.SettledDeleteAutomation(),
			}),
		),
)

const UpdateOrgSettings = Command.make(
	'cloud/settings/UpdateSlackOrgSettings',
	{ args: { slackIntegrationEnabled: Schema.Boolean } },
	(input) =>
		Effect.suspend(() =>
			mutate(readApi().queryClient.auth.admin.organizations.settings.set.mutationOptions(), input),
		).pipe(
			Effect.tap(() =>
				Effect.sync(() => toast.success('Feature settings updated')).pipe(Effect.andThen(refetchOrgSettings)),
			),
			Effect.tapError((error) =>
				reportFailure(error, 'Failed to update feature settings', 'update_org_settings'),
			),
			Effect.match({
				onSuccess: (): Message => SlackIntegrationCardMessage.SettledOrgSettings(),
				onFailure: (): Message => SlackIntegrationCardMessage.SettledOrgSettings(),
			}),
		),
)

// The refresh button's `refetch()`, kept to the channels the editor reads.
const RefetchChannels = Command.make('cloud/settings/RefetchSlackChannels', {}, () =>
	refetchQuery((api) => api.integrations.slack.listChannels.queryKey({ input: {} })).pipe(Effect.as(Component.noop)),
)

const isInvalid = Predicate.isTagged('Invalid')

const CHANNEL_PICKER_ID = 'slack-channel-picker'
const CHANNEL_GROUP = 'channels'

type Automation = SlackOutputs['listAutomations']['automations'][number]

// Stacked square user avatars (the comment-participant pattern) showing an automation's artifact-owner filter.
// Draws nothing for org-wide automations.
const automationOwnerAvatars = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly key: string
		readonly ownerUserIds: readonly string[] | null
		readonly orgMembers: OrgMembersState | null
	},
) => {
	const { ownerUserIds, orgMembers } = input
	if (!ownerUserIds || ownerUserIds.length === 0) {
		return undefined
	}

	const owners = ownerUserIds.map((id) => {
		const member = orgMembers === null ? undefined : memberFor(orgMembers, id)
		return {
			id,
			name: member?.displayName ?? 'Unknown user',
			avatarUrl: member?.avatarUrl,
			initials: member?.initials ?? '?',
		}
	})

	return Tooltip(h, {
		key: input.key,
		props: { side: 'top', align: 'start' },
		view: (tooltip) =>
			TooltipSpanTrigger(tooltip, h.span.class('inline-flex shrink-0')).children(
				AvatarGroup(h, { class: '*:data-[slot=avatar]:ring-0' }).children(
					owners.slice(0, 3).map((owner) =>
						Avatar(h, {
							key: `${input.key}:${owner.id}`,
							props: { src: owner.avatarUrl ?? '' },
							view: (avatar) =>
								AvatarRoot(h, avatar, { class: 'size-5 border border-border' }).children(
									AvatarImage(h, avatar, { alt: owner.name }),
									AvatarFallback(h, avatar, { class: 'text-[8px]' })?.children(owner.initials),
								),
						}),
					),
					owners.length > 3
						? AvatarGroupCount(h, { class: 'size-5 text-[8px]' }).children(`+${owners.length - 3}`)
						: undefined,
				),
				TooltipContent(h, tooltip, {
					class: 'max-w-72',
					children: [
						h.p.class('font-medium').children('Only notifies for artifacts owned by:'),
						h.ul
							.class('mt-1 list-disc space-y-0.5 pl-4')
							.children(owners.map((owner) => h.li.key(owner.id).children(owner.name))),
					],
				}),
			),
	})
}

// `SlackIntegrationCard(h, {})`.
export const SlackIntegrationCard = Html.component({
	name: 'SlackIntegrationCard',
	model: Schema.Struct({
		form: AutomationValidation.State,
		automationEditor: AutomationEditor,
		channelPickerOpen: Schema.Boolean,
		introOpen: Schema.Boolean,
		// Each `useQuery`: null until the observer has reported, as the hook's first render was loading.
		orgSettings: Schema.NullOr(opaque<QueryObserverResult<OrgSettings>>()),
		slackStatus: Schema.NullOr(opaque<QueryObserverResult<SlackOutputs['getStatus']>>()),
		slackChannels: Schema.NullOr(opaque<QueryObserverResult<SlackOutputs['listChannels']>>()),
		slackAutomations: Schema.NullOr(opaque<QueryObserverResult<SlackOutputs['listAutomations']>>()),
		orgMembers: Schema.NullOr(opaque<OrgMembersState>()),
		// `isPending` of each mutation.
		isInstallUrlPending: Schema.Boolean,
		isDisconnectPending: Schema.Boolean,
		isCreatePending: Schema.Boolean,
		isUpdatePending: Schema.Boolean,
		isTogglePending: Schema.Boolean,
		isDeletePending: Schema.Boolean,
		isOrgSettingsPending: Schema.Boolean,
	}),
	message: SlackIntegrationCardMessage,
}).make({
	init: () => ({
		form: AutomationValidation.init(defaultSlackAutomationForm),
		automationEditor: null,
		channelPickerOpen: false,
		introOpen: false,
		orgSettings: null,
		slackStatus: null,
		slackChannels: null,
		slackAutomations: null,
		orgMembers: null,
		isInstallUrlPending: false,
		isDisconnectPending: false,
		isCreatePending: false,
		isUpdatePending: false,
		isTogglePending: false,
		isDeletePending: false,
		isOrgSettingsPending: false,
	}),
	update: {
		ChangedOrgSettings: ($, { settings }) => $.evolve({ orgSettings: settings }),
		// The effect on the connection: once it turns connected and healthy, show the intro unless it was dismissed.
		ChangedSlackStatus: ($, { status }) => {
			const before = $.model.slackStatus?.data
			const after = status.data
			const changed = before?.connected !== after?.connected || before?.needsReauth !== after?.needsReauth
			const next = $.evolve({ slackStatus: status })
			return changed && after?.connected && !after.needsReauth ? next.run(ShowAutomationIntro.make({})) : next
		},
		ChangedSlackChannels: ($, { channels }) => $.evolve({ slackChannels: channels }),
		ChangedSlackAutomations: ($, { automations }) => $.evolve({ slackAutomations: automations }),
		ChangedOrgMembers: ($, { orgMembers }) => $.evolve({ orgMembers }),
		ReadSlackError: ($, { slackError }) =>
			slackError === null ? $.model : $.run(ReportSlackError.make({ slackError })),
		OpenedAutomationIntro: ($) => $.evolve({ introOpen: true }),
		ChangedIntroOpen: ($, { open }) =>
			open ? $.evolve({ introOpen: true }) : $.evolve({ introOpen: false }).run(DismissAutomationIntro.make({})),
		RequestedInstallUrl: ($) => $.evolve({ isInstallUrlPending: true }).run(CreateInstallUrl.make({})),
		ClickedCopyInstallUrl: ($) => $.run(CopyInstallUrl.make({})),
		RequestedDisconnect: ($) => $.evolve({ isDisconnectPending: true }).run(DisconnectSlack.make({})),
		ToggledSlackNotifications: ($, { checked }) =>
			$.evolve({ isOrgSettingsPending: true }).run(UpdateOrgSettings.make({ slackIntegrationEnabled: checked })),
		ChangedChannelPickerOpen: ($, { open }) => $.evolve({ channelPickerOpen: open }),
		PickedChannel: ($, { id }) =>
			$.evolve({ form: (form) => AutomationValidation.change(form, 'channelId', id), channelPickerOpen: false }),
		ClickedRefreshChannels: ($) => $.run(RefetchChannels.make({})),
		UpdatedName: ($, { value }) => $.evolve({ form: (form) => AutomationValidation.change(form, 'name', value) }),
		ToggledEventType: ($, { value }) => {
			const current = $.model.form.values.eventTypes
			const next = current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
			return $.evolve({ form: (form) => AutomationValidation.change(form, 'eventTypes', next) })
		},
		ChangedOwners: ($, { ids }) =>
			$.evolve({ form: (form) => AutomationValidation.change(form, 'ownerUserIds', ids) }),
		ToggledEnabled: ($, { checked }) =>
			$.evolve({ form: (form) => AutomationValidation.change(form, 'enabled', checked) }),
		ClickedCreateAutomation: ($) =>
			$.evolve({
				form: AutomationValidation.init(defaultSlackAutomationForm),
				automationEditor: { mode: 'create' as const },
			}).run(ShowAutomationIntro.make({})),
		ClickedEditAutomation: ($, { id }) => {
			const automation = $.model.slackAutomations?.data?.automations.find((item) => item.id === id)
			return automation === undefined
				? $.model
				: $.evolve({
						form: AutomationValidation.init({
							name: automation.name,
							channelId: automation.channelId,
							eventTypes: automation.eventTypes,
							ownerUserIds: automation.ownerUserIds ?? [],
							enabled: automation.enabled,
						}),
						automationEditor: { mode: 'edit' as const, id: automation.id },
					})
		},
		ClickedCancelEditor: ($) =>
			$.evolve({ form: AutomationValidation.init(defaultSlackAutomationForm), automationEditor: null }),
		SubmittedForm: ($) => {
			const form = AutomationValidation.submit($.model.form)
			const validated = AutomationValidation.validate(form)
			if (Option.isNone(validated.value)) {
				return $.evolve({ form })
			}
			const values = validated.value.value
			const channels = uniqueSlackChannels($.model.slackChannels?.data?.channels ?? [])
			const channel = channels.find((item) => item.id === values.channelId)
			if (!channel) {
				const channelsEmpty = $.model.slackChannels?.isSuccess === true && channels.length === 0
				return $.evolve({ form }).run(
					ShowError.make({
						message: channelsEmpty ? 'No Slack channels are available yet' : 'Choose a Slack channel',
					}),
				)
			}
			// zod's `.trim()` handed the trimmed name to the submit handler.
			const input = {
				name: values.name.trim(),
				channelId: channel.id,
				channelName: channel.name,
				channelIsPrivate: channel.isPrivate,
				eventTypes: values.eventTypes,
				ownerUserIds: values.ownerUserIds.length > 0 ? values.ownerUserIds : null,
				enabled: values.enabled,
			}
			const editor = $.model.automationEditor
			if (editor?.mode === 'edit') {
				return $.evolve({ form, isUpdatePending: true }).run(UpdateAutomation.make({ id: editor.id, ...input }))
			}
			return $.evolve({ form, isCreatePending: true }).run(
				ShowAutomationIntro.make({}),
				CreateAutomation.make(input),
			)
		},
		ClickedToggleAutomation: ($, { id, enabled }) =>
			$.evolve({ isTogglePending: true }).run(ToggleAutomation.make({ id, enabled })),
		ClickedDeleteAutomation: ($, { id }) => $.evolve({ isDeletePending: true }).run(DeleteAutomation.make({ id })),
		SettledInstallUrl: ($) => $.evolve({ isInstallUrlPending: false }),
		SettledDisconnect: ($) => $.evolve({ isDisconnectPending: false }),
		SucceededCreateAutomation: ($) =>
			$.evolve({
				isCreatePending: false,
				form: AutomationValidation.init(defaultSlackAutomationForm),
				automationEditor: null,
			}),
		FailedCreateAutomation: ($) => $.evolve({ isCreatePending: false }),
		SucceededUpdateAutomation: ($) =>
			$.evolve({
				isUpdatePending: false,
				form: AutomationValidation.init(defaultSlackAutomationForm),
				automationEditor: null,
			}),
		FailedUpdateAutomation: ($) => $.evolve({ isUpdatePending: false }),
		SettledToggleAutomation: ($) => $.evolve({ isTogglePending: false }),
		SettledDeleteAutomation: ($) => $.evolve({ isDeletePending: false }),
		SettledOrgSettings: ($) => $.evolve({ isOrgSettingsPending: false }),
	},
	subscriptions: ({ model }) => {
		const status = model.slackStatus?.data
		const channelsEnabled = !!(status?.connected && !status.needsReauth)
		const automationsEnabled = !!status?.connected
		return [
			Subscription.make(
				'org-settings',
				apiQueryStream(({ queryClient }) =>
					queryClient.auth.admin.organizations.settings.get.queryOptions({
						input: {},
						refetchInterval: 10_000,
					}),
				).pipe(Stream.map((settings) => SlackIntegrationCardMessage.ChangedOrgSettings({ settings }))),
			),
			Subscription.make(
				'slack-status',
				apiQueryStream(({ queryClient }) =>
					queryClient.integrations.slack.getStatus.queryOptions({ input: {}, refetchInterval: 10_000 }),
				).pipe(Stream.map((status) => SlackIntegrationCardMessage.ChangedSlackStatus({ status }))),
			),
			Subscription.make('slack-channels', [channelsEnabled], ([enabled]) =>
				apiQueryStream(({ queryClient }) => ({
					...queryClient.integrations.slack.listChannels.queryOptions({ input: {} }),
					enabled,
				})).pipe(Stream.map((channels) => SlackIntegrationCardMessage.ChangedSlackChannels({ channels }))),
			),
			Subscription.make('slack-automations', [automationsEnabled], ([enabled]) =>
				apiQueryStream(({ queryClient }) => ({
					...queryClient.integrations.slack.listAutomations.queryOptions({ input: {} }),
					enabled,
				})).pipe(
					Stream.map((automations) => SlackIntegrationCardMessage.ChangedSlackAutomations({ automations })),
				),
			),
			Subscription.make(
				'org-members',
				orgMembersStream().pipe(
					Stream.map((orgMembers) => SlackIntegrationCardMessage.ChangedOrgMembers({ orgMembers })),
				),
			),
			// `useMountEffect`: only the value the URL held when the card mounted.
			Subscription.make(
				'slack-error',
				searchParamStream('slack_error').pipe(
					Stream.take(1),
					Stream.map((value) =>
						SlackIntegrationCardMessage.ReadSlackError({
							slackError: typeof value === 'string' && value !== '' ? value : null,
						}),
					),
				),
			),
		]
	},
	view: (h, model) => {
		const msg = SlackIntegrationCardMessage
		const status = model.slackStatus?.data
		const connected = status?.connected === true
		const needsReauth = status?.needsReauth === true
		const form = model.form
		const { fields } = AutomationValidation.validate(form)

		const channelsQuery = model.slackChannels
		const slackChannels = uniqueSlackChannels(channelsQuery?.data?.channels ?? [])
		const channelsErrored = channelsQuery?.isError === true
		const channelsFetching = channelsQuery?.isFetching === true
		const channelsInitialLoading = channelsFetching && channelsQuery?.data === undefined
		const channelsEmpty = channelsQuery?.isSuccess === true && slackChannels.length === 0
		const channelsUnavailable = channelsErrored || channelsEmpty
		const channelPlaceholder = slackChannelPlaceholder(channelsInitialLoading, channelsEmpty, channelsErrored)

		const automationsQuery = model.slackAutomations
		const automationsLoaded = automationsQuery?.isSuccess === true
		const automations = automationsQuery?.data?.automations ?? []
		const editorOpen = model.automationEditor !== null || (automationsLoaded && automations.length === 0)
		const editor = model.automationEditor
		const editingId = editor?.mode === 'edit' ? editor.id : null

		const orgMembersLoading = model.orgMembers === null || model.orgMembers.isLoading
		const ownerUserOptions = (model.orgMembers?.members ?? []).map((member) => ({
			id: member.id,
			name: member.displayName,
			description: member.email,
			avatarUrl: member.avatarUrl,
			initials: member.initials,
		}))

		const introDialog = Dialog(h, {
			key: 'slack-automation-intro',
			props: { open: model.introOpen },
			onEmit: {
				RequestedOpen: () => undefined,
				RequestedClose: () => msg.ChangedIntroOpen({ open: false }),
			},
			view: (dialog) =>
				DialogContent(h, dialog, {
					class: '!max-w-4xl gap-5 p-0 overflow-hidden',
					children: [
						h.div.class('space-y-4 p-6 pb-0').children(
							DialogHeader(h).children(
								DialogTitle(h, dialog).children('How Slack automations work'),
								DialogDescription(h, dialog).children(
									'A Slack automation sends selected HumanLayer events for selected users to one Slack channel. Create separate automations when different channels need different events or user filters.',
								),
							),
							h.div.class('overflow-hidden rounded-lg border bg-muted/20').children(
								h.img
									.attrs({
										src: '/integrations/slack-automation-diagram.png',
										alt: 'Diagram showing Slack automation events and users routing to a single channel',
									})
									.class('w-full'),
							),
						),
						DialogFooter(h, { class: 'border-t bg-muted/20 px-6 py-4' }).children(
							Button(h, {
								variant: 'ghost',
								element: h.a.attrs({
									href: SLACK_INTEGRATION_DOCS_URL,
									target: '_blank',
									rel: 'noreferrer',
								}),
							}).children(
								'Read setup guide',
								Icon(h, 'ExternalLink', ExternalLink, { class: 'ml-2 h-3.5 w-3.5' }),
							),
							Button(h)
								.on('click', msg.ChangedIntroOpen({ open: false }))
								.children('Got it'),
						),
					],
				}) ?? h.text(''),
		})

		const nameField = fields.name
		const nameInvalid = isInvalid(nameField)
		const nameRow = Field(h)
			.attr('data-invalid', String(nameInvalid))
			.children(
				FieldLabel(h, { class: 'text-xs' }).attr('for', 'name').children('Automation name'),
				Input(h)
					.attrs({
						name: 'name',
						id: 'name',
						'aria-invalid': String(nameInvalid),
						placeholder: 'Task artifact updates',
					})
					.value(form.values.name)
					.on('input', ({ value }) => msg.UpdatedName({ value })),
				nameInvalid && FieldError(h, { errors: [{ message: nameField.errors[0] }] }),
			)

		const channelField = fields.channelId
		const channelInvalid = isInvalid(channelField)
		const selectedChannel = slackChannels.find((channel) => channel.id === form.values.channelId)
		const channelRow = Field(h)
			.attr('data-invalid', String(channelInvalid))
			.children(
				FieldLabel(h, { class: 'text-xs' }).children('Channel'),
				Popover(h, {
					key: 'slack-channel-picker',
					props: {
						open: model.channelPickerOpen,
						align: 'start',
						sideOffset: 4,
						triggerId: CHANNEL_PICKER_ID,
					},
					onEmit: { ChangedOpen: ({ open }) => msg.ChangedChannelPickerOpen({ open }) },
					view: (popover) =>
						h.div.class('flex items-center gap-2').children(
							PopoverContent(h, popover, {
								class: 'w-[320px] p-0',
								children: [
									CommandPalette(h, {
										props: {
											items: slackChannels.map((channel) => ({
												value: channel.id,
												keywords: [channel.name, channel.id],
												group: CHANNEL_GROUP,
											})),
										},
										onEmit: {
											Typed: () => undefined,
											Picked: ({ value }) => msg.PickedChannel({ id: value }),
											Highlighted: () => undefined,
										},
										view: (command) =>
											CommandRoot(h, command).children(
												CommandInput(h, command, { placeholder: 'Search channels...' }),
												CommandList(h, command, {
													class: 'max-h-64',
													children: [
														CommandEmpty(h, command, { children: ['No channels found.'] }),
														command.shown.length === 0
															? undefined
															: CommandGroup(h, {
																	group: CHANNEL_GROUP,
																	children: command.shown.map((item) => {
																		const channel = slackChannels.find(
																			(candidate) => candidate.id === item.value,
																		)
																		if (channel === undefined) {
																			return undefined
																		}
																		return CommandItem(h, command, {
																			value: channel.id,
																			children: [
																				Icon(h, 'Check', Check, {
																					class: cn(
																						'h-4 w-4',
																						form.values.channelId ===
																							channel.id
																							? 'opacity-100'
																							: 'opacity-0',
																					),
																				}),
																				h.span
																					.class('truncate')
																					.children(`#${channel.name}`),
																				channel.isPrivate
																					? h.span
																							.class(
																								'ml-auto text-xs text-muted-foreground',
																							)
																							.children('private')
																					: undefined,
																			],
																		}).key(channel.id)
																	}),
																}).key(CHANNEL_GROUP),
													],
												}),
											),
									}),
								],
							}),
							PopoverTrigger(
								popover,
								Button(h, {
									type: 'button',
									variant: 'outline',
									class: 'flex-1 justify-between',
								}).attrs({
									id: CHANNEL_PICKER_ID,
									role: 'combobox',
									'aria-expanded': String(model.channelPickerOpen),
								}),
								{ disabled: channelsInitialLoading || channelsUnavailable },
							).children(
								h.span
									.class('truncate')
									.children(
										selectedChannel
											? `#${selectedChannel.name}${selectedChannel.isPrivate ? ' (private)' : ''}`
											: channelPlaceholder,
									),
								Icon(h, 'ChevronsUpDown', ChevronsUpDown, {
									class: 'ml-2 h-4 w-4 shrink-0 opacity-50',
								}),
							),
							Button(h, { type: 'button', size: 'icon', variant: 'ghost', class: 'shrink-0' })
								.on('click', msg.ClickedRefreshChannels())
								.disabled(channelsFetching)
								.attr('aria-label', 'Refresh Slack channels')
								.children(
									Icon(h, 'RefreshCw', RefreshCw, {
										class: cn('h-3.5 w-3.5', channelsFetching && 'animate-spin'),
									}),
								),
						),
				}),
				channelInvalid && FieldError(h, { errors: [{ message: channelField.errors[0] }] }),
			)

		const eventsField = fields.eventTypes
		const eventsInvalid = isInvalid(eventsField)
		const eventsRow = Field(h)
			.attr('data-invalid', String(eventsInvalid))
			.children(
				FieldLabel(h, { class: 'text-xs' }).children('Events'),
				h.div.class('flex flex-wrap gap-3').children(
					slackEventTypes.map((eventType) =>
						h.label
							.key(eventType.value)
							.class('flex items-center gap-2 text-sm')
							.children(
								Checkbox(h, {
									key: eventType.value,
									checked: form.values.eventTypes.includes(eventType.value),
									onCheckedChange: () => msg.ToggledEventType({ value: eventType.value }),
								}),
								eventType.label,
							),
					),
				),
				eventsInvalid && FieldError(h, { errors: [{ message: eventsField.errors[0] }] }),
			)

		const ownersRow = Field(h).children(
			FieldLabel(h, { class: 'text-xs' }).children('Filter by artifact owner (optional)'),
			h.p
				.class('text-xs text-muted-foreground')
				.children('Only notify for artifacts owned by these users. Leave empty to notify for all owners.'),
			UserMultiSelect(h, {
				key: 'slack-owner-select',
				props: {
					users: ownerUserOptions,
					selectedIds: form.values.ownerUserIds,
					placeholder: 'All owners',
					searchPlaceholder: 'Search users...',
					emptyMessage: 'No matching users',
					disabled: orgMembersLoading,
					class: 'w-full normal-case tracking-normal',
				},
				onEmit: { ChangedSelection: ({ selectedIds }) => msg.ChangedOwners({ ids: selectedIds }) },
			}),
		)

		const editorForm = () =>
			h.form
				.class('space-y-3 rounded-md bg-muted/30 p-3')
				.on('submit', msg.SubmittedForm(), { preventDefault: true })
				.children(
					h.div.class('grid gap-3 md:grid-cols-[1fr_220px]').children(nameRow, channelRow),
					eventsRow,
					ownersRow,
					h.div.class('flex items-center justify-end gap-3').children(
						editingId
							? h.label.class('mr-auto flex items-center gap-2 text-sm').children(
									Switch(h, {
										checked: form.values.enabled,
										onCheckedChange: (checked) => msg.ToggledEnabled({ checked }),
									}),
									'Enabled',
								)
							: undefined,
						h.div.class('flex gap-2').children(
							editor !== null
								? Button(h, { type: 'button', size: 'sm', variant: 'ghost' })
										.on('click', msg.ClickedCancelEditor())
										.children('Cancel')
								: undefined,
							Button(h, { type: 'submit', size: 'sm' })
								.disabled(model.isCreatePending || model.isUpdatePending)
								.children(editingId ? 'Save changes' : 'Create automation'),
						),
					),
				)

		const automationRow = (automation: Automation) =>
			h.div
				.key(automation.id)
				.class('flex items-center justify-between gap-3 rounded-md border p-2')
				.children(
					// Name + meta dim when the automation is disabled.
					h.div.class(cn('min-w-0', !automation.enabled && 'opacity-50')).children(
						h.div
							.class('flex items-center gap-2')
							.children(h.span.class('truncate text-sm font-medium').children(automation.name)),
						h.div.class('flex items-center gap-1 text-xs text-muted-foreground').children(
							h.span
								.class('truncate')
								.children(
									`#${automation.channelName ?? automation.channelId} - ${automation.eventTypes.length} events`,
								),
							Tooltip(h, {
								key: `${automation.id}:events`,
								props: { side: 'top', align: 'start' },
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										h.button
											.attrs({ type: 'button', 'aria-label': 'View notification events' })
											.class('shrink-0 text-muted-foreground hover:text-foreground'),
									).children(
										Icon(h, 'Info', Info, { class: 'h-3.5 w-3.5' }),
										TooltipContent(h, tooltip, {
											class: 'max-w-72',
											children: [
												h.p
													.class('font-medium')
													.children('Notifications are sent for the following events:'),
												h.ul
													.class('mt-1 list-disc space-y-0.5 pl-4')
													.children(
														formatSlackEventLabels(automation.eventTypes).map((label) =>
															h.li.key(label).children(label),
														),
													),
											],
										}),
									),
							}),
						),
					),
					h.div.class('flex items-center gap-2').children(
						h.div.class(cn(!automation.enabled && 'opacity-50')).children(
							automationOwnerAvatars(h, {
								key: `${automation.id}:owners`,
								ownerUserIds: automation.ownerUserIds,
								orgMembers: model.orgMembers,
							}),
						),
						h.div.class('flex items-center gap-0.5').children(
							// Bell toggles enabled/disabled (mirrors the task-header control).
							Tooltip(h, {
								key: `${automation.id}:toggle`,
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										Button(h, { size: 'icon', variant: 'ghost', class: 'h-8 w-8' })
											.attr(
												'aria-label',
												automation.enabled ? 'Disable automation' : 'Enable automation',
											)
											.on(
												'click',
												msg.ClickedToggleAutomation({
													id: automation.id,
													enabled: !automation.enabled,
												}),
											)
											.disabled(model.isTogglePending),
									).children(
										automation.enabled
											? Icon(h, 'Bell', Bell, { class: 'h-4 w-4 text-primary' })
											: Icon(h, 'BellOff', BellOff, { class: 'h-4 w-4 text-muted-foreground' }),
										TooltipContent(h, tooltip, {
											children: [
												automation.enabled ? 'Disable notifications' : 'Enable notifications',
											],
										}),
									),
							}),
							Tooltip(h, {
								key: `${automation.id}:edit`,
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										Button(h, { size: 'icon', variant: 'ghost', class: 'h-8 w-8' })
											.attr('aria-label', 'Edit automation')
											.on('click', msg.ClickedEditAutomation({ id: automation.id })),
									).children(
										Icon(h, 'Pencil', Pencil, { class: 'h-4 w-4' }),
										TooltipContent(h, tooltip, { children: ['Edit'] }),
									),
							}),
							Tooltip(h, {
								key: `${automation.id}:delete`,
								props: {},
								view: (tooltip) =>
									TooltipTrigger(
										tooltip,
										Button(h, {
											size: 'icon',
											variant: 'ghost',
											class: 'h-8 w-8 text-muted-foreground hover:text-destructive',
										})
											.attr('aria-label', 'Delete automation')
											.on('click', msg.ClickedDeleteAutomation({ id: automation.id }))
											.disabled(model.isDeletePending),
									).children(
										Icon(h, 'Trash2', Trash2, { class: 'h-4 w-4' }),
										TooltipContent(h, tooltip, { children: ['Delete'] }),
									),
							}),
						),
					),
				)

		const automationsPanel = () =>
			h.div.class('space-y-4 rounded-md border p-3').children(
				h.div.class('flex items-center justify-between gap-3').children(
					h.div.children(
						Label(h, { class: 'text-sm font-medium' }).children('Notification automations'),
						h.p
							.class('text-xs text-muted-foreground')
							.children('Send selected task activity to Slack channels.'),
					),
					!editorOpen
						? Button(h, { size: 'sm', variant: 'outline' })
								.on('click', msg.ClickedCreateAutomation())
								.children(Icon(h, 'Plus', Plus, { class: 'mr-2 h-4 w-4' }), 'Create another automation')
						: undefined,
				),
				editorOpen ? editorForm() : undefined,
				channelsEmpty
					? h.p
							.class('text-xs text-muted-foreground')
							.children(
								'No channels found. Confirm the Slack app has channels:read/groups:read scopes, then invite the HumanLayer app to private channels with /invite and refresh.',
							)
					: undefined,
				channelsErrored
					? h.p
							.class('text-xs text-destructive')
							.children('Unable to load Slack channels. Reconnect Slack or try refreshing channels.')
					: undefined,
				h.div
					.class('space-y-2')
					.children(
						automationsLoaded && automations.length === 0
							? h.p.class('text-sm text-muted-foreground').children('No Slack automations yet.')
							: undefined,
						automations.map(automationRow),
					),
			)

		const connectedBody = () =>
			h.div.class('space-y-3').children(
				h.div.class('flex items-center justify-between gap-4').children(
					h.div
						.class('space-y-1')
						.children(
							Label(h, { class: 'text-sm' }).children('Enable Slack Notifications'),
							h.p
								.class('text-sm text-muted-foreground')
								.children('Allow notification automations to post into Slack.'),
						),
					Switch(h, {
						checked: model.orgSettings?.data?.slackIntegrationEnabled ?? false,
						onCheckedChange: (checked) => msg.ToggledSlackNotifications({ checked }),
						disabled:
							model.orgSettings === null || model.orgSettings.isLoading || model.isOrgSettingsPending,
					}),
				),
				status?.teamName
					? h.div
							.class('flex items-center gap-2 text-sm text-muted-foreground')
							.children(Icon(h, 'Link2', Link2, { class: 'h-4 w-4' }), h.span.children(status.teamName))
					: undefined,
				needsReauth
					? h.div
							.class('flex gap-2')
							.children(
								Button(h, { size: 'sm', variant: 'destructive' })
									.on('click', msg.RequestedInstallUrl())
									.children('Reconnect Slack'),
								Button(h, { size: 'sm', variant: 'ghost' })
									.on('click', msg.ClickedCopyInstallUrl())
									.children('Copy handoff URL'),
							)
					: undefined,
				!needsReauth ? automationsPanel() : undefined,
			)

		const disconnectedBody = () =>
			h.div.class('flex gap-2').children(
				Button(h, { variant: 'outline' })
					.on('click', msg.RequestedInstallUrl())
					.disabled(model.isInstallUrlPending)
					.children(Icon(h, 'Link2', Link2, { class: 'mr-2 h-4 w-4' }), 'Connect Slack'),
				Button(h, { variant: 'ghost' }).on('click', msg.ClickedCopyInstallUrl()).children('Copy handoff URL'),
			)

		// The React fragment's first child: a top-layer dialog drawn in place as the last child, where it adds no node while closed.
		return h.div.class('space-y-3').children(
			h.div.class('flex items-center justify-between gap-3').children(
				h.div.class('flex items-center gap-2').children(
					Label(h, { class: 'text-sm font-medium' }).children('Slack'),
					connected && !needsReauth
						? SlackStatusBadge(h, {
								key: 'slack-status-badge',
								props: { isPending: model.isDisconnectPending },
								onEmit: { Disconnected: () => msg.RequestedDisconnect() },
							})
						: undefined,
					needsReauth
						? Badge(h, { variant: 'destructive', class: 'gap-1' }).children(
								Icon(h, 'CircleAlert', CircleAlert, { class: 'h-3 w-3' }),
								'Needs Reconnection',
							)
						: undefined,
				),
				Button(h, {
					variant: 'link',
					class: 'h-auto p-0 text-sm',
					element: h.a.attrs({ href: SLACK_INTEGRATION_DOCS_URL, target: '_blank', rel: 'noreferrer' }),
				}).children('Setup guide', Icon(h, 'ExternalLink', ExternalLink, { class: 'ml-1 h-3.5 w-3.5' })),
			),
			h.p
				.class('text-sm text-muted-foreground')
				.children('Connect Slack to send task artifact updates to your workspace.'),
			connected ? connectedBody() : disconnectedBody(),
			introDialog,
		)
	},
})

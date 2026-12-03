/**
 * IssueSourceSection.ui.ts
 *
 * Section component for issue source selection (inline/linear/jira/github) and ticket fields. It subscribes to the
 * form and the stores itself, as the React section did through Zustand selectors and react-hook-form's hooks.
 *
 * Draw it as `IssueSourceSection(h, { props: {...}, onEmit: { RequestedPersistAxisPreferences: ({ issueSource }) => msg,
 * RequestedSelectGitHubRepository: ({ repository }) => msg, RequestedChangeGitHubIssueInput: ({ value }) => msg } })`.
 * The three events replace the `persistAxisPreferences`, `onSelectGitHubRepository` and `onGitHubIssueInputChange`
 * callbacks. React drew a fragment: this draws a `contents` box around the fields, because a component's view is one node.
 */
import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Field, FieldError, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { SyncGridAnimation } from '@humanlayer/ui/components/sync-grid-animation.ui'
import { Textarea } from '@humanlayer/ui/components/textarea.ui'
import { hasBridge, readBridge } from '@humanlayer/ui/effect-ui/bridge'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import type { useAuth } from '@workos-inc/authkit-react'
import { Effect, Schema, Stream } from 'effect'
import type { UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'

import { GitHubIssueInput } from '@/components/GitHubIssueInput.ui'
import type { GitHubIssuePreviewData } from '@/components/GitHubIssuePreview.ui'
import { GitHubIssuePreview } from '@/components/GitHubIssuePreview.ui'
import type { GitHubRepositoryOption } from '@/components/GitHubRepositoryPicker.ui'
import { GitHubRepositoryPicker } from '@/components/GitHubRepositoryPicker.ui'
import { IntegrationCTA } from '@/components/IntegrationCTA.ui'
import { IntegrationNotSetUpNotice } from '@/components/IntegrationNotSetUpNotice.ui'
import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2.shared'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { readApi } from '@/effect-ui/query.ui'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { useSettingsStore } from '@/hooks/stores/settingsStore'
import { useTaskSettingsStore } from '@/hooks/stores/taskSettingsStore'
import { browserAuthStream } from '@/hooks/use-browser-auth.ui'
import { integrationNotSetUpMessage } from '@/lib/integration-capabilities'
import { isLookupError, type TicketLookupError } from '@/lib/ticket-lookup-error'
import { openCloudUrl, openExternal } from '@/lib/url-opener'
import { getOrgSettingsUrl } from '@/utils/artifact-links'

import { AxisSelector } from './shared.ui'

const IssueSource = Schema.Literals(['inline', 'linear', 'jira', 'github'])
type IssueSource = typeof IssueSource.Type

// The error of a field as the form reports it: its message, when it has one.
const FieldErrorSnapshot = Schema.Struct({ message: Schema.UndefinedOr(Schema.String) })

export const IssueSourceSectionProps = Schema.Struct({
	// Ticket fetch state (computed in parent via useTicketAutoFetch)
	isFetchingTicket: Schema.Boolean,
	isFetchingJiraTicket: Schema.Boolean,
	linearLookupError: Schema.NullOr(opaque<TicketLookupError>()),
	githubRepositories: Schema.Array(opaque<GitHubRepositoryOption>()),
	selectedGitHubRepository: Schema.NullOr(opaque<GitHubRepositoryOption>()),
	githubPreview: Schema.NullOr(opaque<GitHubIssuePreviewData>()),
	isFetchingGitHubPreview: Schema.Boolean,
	githubInputError: Schema.NullOr(Schema.String),
	githubEnabled: Schema.Boolean,
	githubDisabledReason: Schema.NullOr(Schema.String),
})

// Axis preferences persistence needs the parent's context (hostId/directory), so the section asks for it.
export const IssueSourceSectionEvents = UiSchema.TaggedEnum({
	RequestedPersistAxisPreferences: { issueSource: IssueSource },
	RequestedSelectGitHubRepository: { repository: opaque<GitHubRepositoryOption>() },
	RequestedChangeGitHubIssueInput: { value: Schema.String },
})

const IssueSourceSectionModel = Schema.Struct({
	hasForm: Schema.Boolean,
	issueSource: Schema.UndefinedOr(IssueSource),
	ticketDescription: Schema.UndefinedOr(Schema.String),
	ticketId: Schema.UndefinedOr(Schema.String),
	ticketIdError: Schema.UndefinedOr(FieldErrorSnapshot),
	isSubmitting: Schema.Boolean,
	linearEnabled: Schema.Boolean,
	jiraEnabled: Schema.Boolean,
	linearNeedsReauth: Schema.Boolean,
	jiraNeedsReauth: Schema.Boolean,
	// Whether this deployment has the keys at all; without them there is nothing to connect.
	linearConfigured: Schema.Boolean,
	jiraConfigured: Schema.Boolean,
	githubConfigured: Schema.Boolean,
	isAdmin: Schema.Boolean,
})

const IssueSourceSectionMessage = UiSchema.TaggedEnum({
	ChangedForm: {
		hasForm: Schema.Boolean,
		issueSource: Schema.UndefinedOr(IssueSource),
		ticketDescription: Schema.UndefinedOr(Schema.String),
		ticketId: Schema.UndefinedOr(Schema.String),
		ticketIdError: Schema.UndefinedOr(FieldErrorSnapshot),
	},
	ChangedSubmitting: { isSubmitting: Schema.Boolean },
	ChangedIntegrations: {
		linearEnabled: Schema.Boolean,
		jiraEnabled: Schema.Boolean,
		linearNeedsReauth: Schema.Boolean,
		jiraNeedsReauth: Schema.Boolean,
		linearConfigured: Schema.Boolean,
		jiraConfigured: Schema.Boolean,
		githubConfigured: Schema.Boolean,
	},
	ChangedAdmin: { isAdmin: Schema.Boolean },
	ClickedIssueSource: { value: IssueSource },
	CompletedChangeIssueSource: { value: IssueSource },
	UpdatedTicketDescription: { value: Schema.String },
	UpdatedTicketId: { value: Schema.String },
	// The "open settings" link of an integration prompt and the one in a ticket lookup hint.
	RequestedOpenSettings: {},
	PickedGitHubRepository: { repository: opaque<GitHubRepositoryOption>() },
	UpdatedGitHubIssueInput: { value: Schema.String },
})

interface FormSnapshot {
	readonly hasForm: boolean
	readonly issueSource: IssueSource | undefined
	readonly ticketDescription: string | undefined
	readonly ticketId: string | undefined
	readonly ticketIdError: { readonly message: string | undefined } | undefined
}

const NO_FORM: FormSnapshot = {
	hasForm: false,
	issueSource: undefined,
	ticketDescription: undefined,
	ticketId: undefined,
	ticketIdError: undefined,
}

// `useWatch` on the three fields and `useFormState`'s error of `ticketId`.
const readSnapshot = (form: UseFormReturn<NewTaskFormV2Input> | null): FormSnapshot => {
	if (form === null) {
		return NO_FORM
	}
	const error = form.getFieldState('ticketId').error
	return {
		hasForm: true,
		issueSource: form.getValues('issueSource'),
		ticketDescription: form.getValues('ticketDescription'),
		ticketId: form.getValues('ticketId'),
		ticketIdError: error === undefined ? undefined : { message: error.message },
	}
}

// The form is set into the store on mount and cleared on unmount; its values and errors are watched for as long as it is there.
const formStream = (form: UseFormReturn<NewTaskFormV2Input> | null): Stream.Stream<FormSnapshot> =>
	form === null
		? Stream.make(NO_FORM)
		: storeStream({
				subscribe: (changed) =>
					form.subscribe({ formState: { values: true, errors: true }, callback: changed }),
				read: () => readSnapshot(form),
			})

const isAdminOf = (auth: ReturnType<typeof useAuth>) => auth.roles?.includes('admin') ?? false

// `handleConnectLinear` / `handleConnectJira`: the connect button awaits them, and a rejection shows its own failure text.
const connectLinear = async () => {
	try {
		const { url } = await readApi().client.integrations.linear.createInstallUrl({ client: 'native' })
		await openExternal(url)
	} catch (error) {
		toast.error('Unable to start the Linear connection. Open settings to try again.')
		throw error
	}
}

const connectJira = async () => {
	try {
		const { url } = await readApi().client.integrations.jira.createInstallUrl({ client: 'native' })
		await openExternal(url)
	} catch (error) {
		toast.error('Unable to start the Jira connection. Open settings to try again.')
		throw error
	}
}

// `handleIssueSourceChange` without its last call: the form, then the global preference. The section's own
// `persistAxisPreferences` request follows once both are done.
const ChangeIssueSource = Command.make(
	'app/new-task-form/ChangeIssueSource',
	{ args: { value: IssueSource } },
	({ value }) =>
		Effect.sync(() => {
			useNewTaskFormStore.getState().form?.setValue('issueSource', value, { shouldValidate: true })
			useTaskSettingsStore.getState().setV2IssueSource(value)
			return IssueSourceSectionMessage.CompletedChangeIssueSource({ value })
		}),
)

// `form?.setValue('ticketDescription', value)`.
const ChangeTicketDescription = Command.make(
	'app/new-task-form/ChangeTicketDescription',
	{ args: { value: Schema.String } },
	({ value }) =>
		Effect.sync(() => {
			useNewTaskFormStore.getState().form?.setValue('ticketDescription', value)
			return Component.noop
		}),
)

// `form?.setValue('ticketId', value, { shouldValidate: true })`.
const ChangeTicketId = Command.make(
	'app/new-task-form/ChangeTicketId',
	{ args: { value: Schema.String } },
	({ value }) =>
		Effect.sync(() => {
			useNewTaskFormStore.getState().form?.setValue('ticketId', value, { shouldValidate: true })
			return Component.noop
		}),
)

// `handleOpenExternal`: the org settings page, in the system browser or a new tab.
const OpenOrgSettings = Command.make('app/new-task-form/OpenOrgSettings', { args: {} }, () =>
	Effect.sync(() => {
		openCloudUrl(getOrgSettingsUrl())
		return Component.noop
	}),
)

// The Linear or Jira ticket field. `error` is the form's error for the field, or a ticket lookup error with its hint.
// An issue source's axis description: who can set it up, how to connect it, or what it imports.
const sourceDescription = (configured: boolean, enabled: boolean, name: string, enabledDescription: string): string => {
	if (!configured) {
		return integrationNotSetUpMessage(name)
	}
	return enabled ? enabledDescription : `Connect ${name} in settings to enable`
}

const TicketInputField = <Msg>(
	h: Html.H<Msg>,
	input: {
		readonly ticketLabel: string
		readonly ticketIdInputId: string
		readonly placeholder: string
		readonly ticketId: string
		readonly onTicketIdChange: (value: string) => Msg | undefined
		readonly isFetching: boolean
		readonly isSubmitting: boolean
		readonly error?: { readonly message?: string | undefined } | TicketLookupError | undefined
		/** Opens the org settings page, for the ticket lookup error's resolution hint. */
		readonly onOpenExternal: NoInfer<Msg>
	},
) => {
	const { error } = input
	return Field(h)
		.attr('data-invalid', String(!!error))
		.children(
			FieldLabel(h).children(input.ticketLabel),
			h.div.class('relative').children(
				Input(h, { class: 'font-mono pr-8' })
					.attrs({
						id: input.ticketIdInputId,
						placeholder: input.placeholder,
						'aria-invalid': String(!!error),
					})
					.value(input.ticketId)
					.disabled(input.isSubmitting)
					.on('input', ({ value }) => input.onTicketIdChange(value)),
				input.isFetching &&
					SyncGridAnimation(h, {
						variant: 'snake',
						size: 'sm',
						speed: 120,
						class: 'absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground',
					}),
			),
			error && !isLookupError(error) && FieldError(h, { errors: [error] }),
			error &&
				isLookupError(error) &&
				h.div
					.class('space-y-1 text-sm text-destructive')
					.children(
						h.p.children(error.message),
						error.resolutionHint &&
							h.p.children(
								error.resolutionHint.text,
								' ',
								h.button
									.attr('type', 'button')
									.class('underline')
									.on('click', input.onOpenExternal)
									.children(error.resolutionHint.anchorText),
							),
					),
		)
}

/**
 * The issue source axis and the field for the chosen source: the inline description, a Linear or Jira ticket, or a GitHub
 * issue in an installed repository, with the prompt to connect the integration while it is not.
 */
export const IssueSourceSection = Html.component({
	name: 'IssueSourceSection',
	props: IssueSourceSectionProps,
	model: IssueSourceSectionModel,
	message: IssueSourceSectionMessage,
	events: IssueSourceSectionEvents,
}).make({
	init: () => {
		const state = useNewTaskFormStore.getState()
		const settings = useSettingsStore.getState()
		return {
			...readSnapshot(state.form),
			isSubmitting: state.submitState.isSubmitting,
			linearEnabled: settings.linearEnabled,
			jiraEnabled: settings.jiraEnabled,
			linearNeedsReauth: settings.linearNeedsReauth,
			jiraNeedsReauth: settings.jiraNeedsReauth,
			linearConfigured: settings.linearConfigured,
			jiraConfigured: settings.jiraConfigured,
			githubConfigured: settings.githubConfigured,
			isAdmin: hasBridge(AuthBridge) ? isAdminOf(readBridge(AuthBridge)) : false,
		}
	},
	update: {
		ChangedForm: ($, snapshot) => $.evolve(snapshot),
		ChangedSubmitting: ($, { isSubmitting }) => $.evolve({ isSubmitting }),
		ChangedIntegrations: ($, integrations) => $.evolve(integrations),
		ChangedAdmin: ($, { isAdmin }) => $.evolve({ isAdmin }),
		ClickedIssueSource: ($, { value }) => $.evolve({ issueSource: value }).run(ChangeIssueSource.make({ value })),
		CompletedChangeIssueSource: ($, { value }) =>
			$.emit(IssueSourceSectionEvents.RequestedPersistAxisPreferences({ issueSource: value })),
		UpdatedTicketDescription: ($, { value }) =>
			$.evolve({ ticketDescription: value }).run(ChangeTicketDescription.make({ value })),
		UpdatedTicketId: ($, { value }) => $.evolve({ ticketId: value }).run(ChangeTicketId.make({ value })),
		RequestedOpenSettings: ($) => $.run(OpenOrgSettings.make({})),
		PickedGitHubRepository: ($, { repository }) =>
			$.emit(IssueSourceSectionEvents.RequestedSelectGitHubRepository({ repository })),
		UpdatedGitHubIssueInput: ($, { value }) =>
			$.evolve({ ticketId: value }).emit(IssueSourceSectionEvents.RequestedChangeGitHubIssueInput({ value })),
	},
	subscriptions: () => [
		Subscription.make(
			'new-task-form',
			zustandStream(useNewTaskFormStore, (state) => state.form).pipe(
				Stream.switchMap(formStream),
				Stream.map((snapshot) => IssueSourceSectionMessage.ChangedForm(snapshot)),
			),
		),
		Subscription.make(
			'new-task-form-submitting',
			zustandStream(useNewTaskFormStore, (state) => state.submitState.isSubmitting).pipe(
				Stream.map((isSubmitting) => IssueSourceSectionMessage.ChangedSubmitting({ isSubmitting })),
			),
		),
		// Integration availability from settingsStore.
		Subscription.make(
			'integrations',
			zustandStream(useSettingsStore, (state) => ({
				linearEnabled: state.linearEnabled,
				jiraEnabled: state.jiraEnabled,
				linearNeedsReauth: state.linearNeedsReauth,
				jiraNeedsReauth: state.jiraNeedsReauth,
				linearConfigured: state.linearConfigured,
				jiraConfigured: state.jiraConfigured,
				githubConfigured: state.githubConfigured,
			})).pipe(
				Stream.changesWith(
					(left, right) =>
						left.linearEnabled === right.linearEnabled &&
						left.jiraEnabled === right.jiraEnabled &&
						left.linearNeedsReauth === right.linearNeedsReauth &&
						left.jiraNeedsReauth === right.jiraNeedsReauth &&
						left.linearConfigured === right.linearConfigured &&
						left.jiraConfigured === right.jiraConfigured &&
						left.githubConfigured === right.githubConfigured,
				),
				Stream.map((integrations) => IssueSourceSectionMessage.ChangedIntegrations(integrations)),
			),
		),
		// Admin check from useBrowserAuth.
		Subscription.make(
			'is-admin',
			browserAuthStream().pipe(
				Stream.map(isAdminOf),
				Stream.changes,
				Stream.map((isAdmin) => IssueSourceSectionMessage.ChangedAdmin({ isAdmin })),
			),
		),
	],
	view: (h, model) => {
		if (!model.hasForm) {
			return h.text('')
		}
		const {
			isFetchingTicket,
			isFetchingJiraTicket,
			linearLookupError,
			githubRepositories,
			selectedGitHubRepository,
			githubPreview,
			isFetchingGitHubPreview,
			githubInputError,
			githubEnabled,
			githubDisabledReason,
		} = h.props
		const { issueSource, ticketDescription, ticketId, ticketIdError, isSubmitting, isAdmin } = model
		const settingsUrl = getOrgSettingsUrl()

		const issueSourceOptions: { value: IssueSource; label: string; description: string }[] = [
			{
				value: 'inline',
				label: 'Inline',
				description: 'Describe the task directly',
			},
			{
				value: 'linear',
				label: 'Linear',
				description: sourceDescription(
					model.linearConfigured,
					model.linearEnabled,
					'Linear',
					'Import from a Linear ticket',
				),
			},
			{
				value: 'jira',
				label: 'Jira',
				description: sourceDescription(
					model.jiraConfigured,
					model.jiraEnabled,
					'Jira',
					'Import from a Jira ticket',
				),
			},
			{
				value: 'github',
				label: 'GitHub',
				description: sourceDescription(
					model.githubConfigured,
					githubEnabled,
					'GitHub',
					'Import from an installed repository',
				),
			},
		]
		const isLinear = issueSource === 'linear'
		const isJira = issueSource === 'jira'
		const isGitHub = issueSource === 'github'
		const onOpenSettings = () => IssueSourceSectionMessage.RequestedOpenSettings()

		return h.div.class('contents').children(
			// Issue source axis
			AxisSelector(h, {
				label: 'Issue Source',
				options: issueSourceOptions,
				selected: issueSource ?? 'inline',
				onSelect: (value) => IssueSourceSectionMessage.ClickedIssueSource({ value }),
				disabled: isSubmitting,
			}),

			// Inline task description
			issueSource === 'inline' &&
				Field(h).children(
					Textarea(h, { class: 'text-xs' })
						.attrs({
							id: 'ticket-description',
							placeholder: 'Describe what you want to build...',
							rows: '6',
						})
						.value(ticketDescription ?? '')
						.disabled(isSubmitting)
						.on('input', ({ value }) => IssueSourceSectionMessage.UpdatedTicketDescription({ value })),
				),

			// Linear: connection CTA or ticket ID input
			isLinear &&
				!model.linearConfigured &&
				IntegrationNotSetUpNotice(h, { name: 'Linear' }).key('linear-not-set-up'),
			isLinear &&
				model.linearConfigured &&
				!model.linearEnabled &&
				IntegrationCTA(h, {
					key: 'linear-cta',
					props: {
						name: 'Linear',
						needsReauth: model.linearNeedsReauth,
						isAdmin,
						settingsUrl,
						onConnect: connectLinear,
					},
					onEmit: { RequestedOpenSettings: onOpenSettings },
				}),
			isLinear &&
				model.linearConfigured &&
				model.linearEnabled &&
				TicketInputField(h, {
					ticketLabel: 'Linear Ticket ID or URL',
					ticketIdInputId: 'linear-ticket-id',
					placeholder: 'ENG-123 or https://linear.app/acme/issue/ENG-123/title',
					ticketId: ticketId ?? '',
					onTicketIdChange: (value) => IssueSourceSectionMessage.UpdatedTicketId({ value }),
					isFetching: isFetchingTicket,
					isSubmitting,
					error: ticketIdError ?? linearLookupError ?? undefined,
					onOpenExternal: IssueSourceSectionMessage.RequestedOpenSettings(),
				}).key('linear-ticket'),

			// Jira: connection CTA or ticket key input
			isJira && !model.jiraConfigured && IntegrationNotSetUpNotice(h, { name: 'Jira' }).key('jira-not-set-up'),
			isJira &&
				model.jiraConfigured &&
				!model.jiraEnabled &&
				IntegrationCTA(h, {
					key: 'jira-cta',
					props: {
						name: 'Jira',
						needsReauth: model.jiraNeedsReauth,
						isAdmin,
						settingsUrl,
						onConnect: connectJira,
					},
					onEmit: { RequestedOpenSettings: onOpenSettings },
				}),
			isJira &&
				model.jiraConfigured &&
				model.jiraEnabled &&
				TicketInputField(h, {
					ticketLabel: 'Jira Ticket Key',
					ticketIdInputId: 'jira-ticket-id',
					placeholder: 'PROJ-123',
					ticketId: ticketId ?? '',
					onTicketIdChange: (value) => IssueSourceSectionMessage.UpdatedTicketId({ value }),
					isFetching: isFetchingJiraTicket,
					isSubmitting,
					error: ticketIdError,
					onOpenExternal: IssueSourceSectionMessage.RequestedOpenSettings(),
				}).key('jira-ticket'),

			isGitHub &&
				!model.githubConfigured &&
				IntegrationNotSetUpNotice(h, { name: 'GitHub' }).key('github-not-set-up'),
			isGitHub &&
				model.githubConfigured &&
				!githubEnabled &&
				h.div.class('space-y-2').children(
					IntegrationCTA(h, {
						key: 'github-cta',
						props: { name: 'GitHub', needsReauth: false, isAdmin, settingsUrl },
						onEmit: { RequestedOpenSettings: onOpenSettings },
					}),
					githubDisabledReason && h.p.class('text-xs text-muted-foreground').children(githubDisabledReason),
				),

			isGitHub &&
				githubEnabled &&
				h.div.class('space-y-4').children(
					GitHubRepositoryPicker(h, {
						parent: Field(h).children(FieldLabel(h).children('Installed repository')),
						repositories: githubRepositories,
						selectedRepositoryId: selectedGitHubRepository?.repositoryId ?? null,
						onSelect: (repository) => IssueSourceSectionMessage.PickedGitHubRepository({ repository }),
						disabled: isSubmitting,
					}),
					GitHubIssueInput(h, {
						value: ticketId ?? '',
						onChange: (value) => IssueSourceSectionMessage.UpdatedGitHubIssueInput({ value }),
						isFetching: isFetchingGitHubPreview,
						disabled: isSubmitting,
						error: githubInputError ?? ticketIdError?.message ?? null,
					}),
					githubPreview && GitHubIssuePreview(h, { props: { preview: githubPreview } }),
				),
		)
	},
})

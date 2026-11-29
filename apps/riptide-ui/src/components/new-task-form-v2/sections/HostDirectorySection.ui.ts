/**
 * HostDirectorySection.ui.ts
 *
 * Section component for host selection and directory input in the NewTaskFormV2. Subscribes to the form and the
 * stores itself, as the React section did through Zustand selectors and `useWatch`.
 *
 * Draw it as `HostDirectorySection(h, { props: { setAsDefault }, onEmit: { PickedHost: ({ hostId }) => msg,
 * BlurredDirectory: () => msg, ToggledSetAsDefault: ({ checked }) => msg } })`. React drew a fragment: this draws a
 * `contents` box around the host picker and the directory field, because a component's view is one node.
 */
import { Command, Component, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Checkbox } from '@humanlayer/ui/components/checkbox.ui'
import { Field, FieldDescription, FieldLabel } from '@humanlayer/ui/components/field.ui'
import { Input } from '@humanlayer/ui/components/input.ui'
import { Label } from '@humanlayer/ui/components/label.ui'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@humanlayer/ui/components/select.ui'
import { bridgeStream } from '@humanlayer/ui/effect-ui/bridge'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { storeStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Monitor } from 'lucide'
import type { UseFormReturn } from 'react-hook-form'

import { getOnlineHostKey } from '@/collections/online-host-key'
import { DirectorySearchInputWithFilesystem } from '@/components/DirectorySearchInputWithFilesystem.ui'
import type { NewTaskFormV2Input } from '@/components/NewTaskFormV2'
import { AuthBridge } from '@/effect-ui/bridge-keys'
import { noLiveQueryRead } from '@/effect-ui/live-query.ui'
import { recentDirectoriesOf, recentDirectoriesStream } from '@/hooks/live-queries/useRecentDirectories.ui'
import { useNewTaskFormStore } from '@/hooks/stores/newTaskFormStore'
import { type AgentType, type ProviderType, useSettingsStore } from '@/hooks/stores/settingsStore'
import { guardCodingAgentSetup } from '@/hooks/use-coding-agent-setup-guard.ui'
import type { EffectiveHost, UseEffectiveHostResult } from '@/hooks/use-effective-host'
import { effectiveHostStream } from '@/hooks/use-effective-host.ui'
import { hostAliasesStream } from '@/hooks/use-host-aliases.ui'
import { isDesktop } from '@/lib/utils'

type RecentDirectoriesRead = Stream.Success<ReturnType<typeof recentDirectoriesStream>>
type HostAliases = Stream.Success<ReturnType<typeof hostAliasesStream>>['data']

export const HostDirectorySectionProps = Schema.Struct({
	// Set as default state (UI state managed in parent)
	setAsDefault: Schema.Boolean,
})

// The parent coordinates the last used host and the axis preferences, so the section reports what the user did.
export const HostDirectorySectionEvents = UiSchema.TaggedEnum({
	PickedHost: { hostId: Schema.String },
	BlurredDirectory: {},
	ToggledSetAsDefault: { checked: Schema.Boolean },
})

interface FormSnapshot {
	readonly directory: string
	readonly codingAgent: AgentType | undefined
	readonly provider: ProviderType
}

// `useWatch` on `directory`, `codingAgent` and `provider`. `null` while the store holds no form.
const readSnapshot = (form: UseFormReturn<NewTaskFormV2Input> | null): FormSnapshot | null =>
	form === null
		? null
		: {
				directory: form.getValues('directory'),
				codingAgent: form.getValues('codingAgent'),
				provider: form.getValues('provider'),
			}

const sameSnapshot = (left: FormSnapshot | null, right: FormSnapshot | null) =>
	left === right ||
	(left !== null &&
		right !== null &&
		left.directory === right.directory &&
		left.codingAgent === right.codingAgent &&
		left.provider === right.provider)

// The form is set into the store on mount and cleared on unmount; its values are watched for as long as it is there.
const formStream = (form: UseFormReturn<NewTaskFormV2Input> | null): Stream.Stream<FormSnapshot | null> =>
	form === null
		? Stream.make(null)
		: storeStream({
				subscribe: (changed) => form.subscribe({ formState: { values: true }, callback: changed }),
				read: () => readSnapshot(form),
			}).pipe(Stream.changesWith(sameSnapshot))

const HostDirectorySectionMessage = UiSchema.TaggedEnum({
	ChangedForm: { form: opaque<FormSnapshot | null>() },
	ChangedSubmitting: { isSubmitting: Schema.Boolean },
	ChangedDefaultDirectory: { defaultDirectory: Schema.String },
	ChangedUser: { userId: Schema.NullOr(Schema.String) },
	ChangedHostAliases: { aliases: opaque<HostAliases>() },
	ChangedEffectiveHost: { host: opaque<UseEffectiveHostResult>() },
	ChangedRecentDirectories: { read: opaque<RecentDirectoriesRead>() },
	PickedHostSelect: { hostId: Schema.String },
	UpdatedDirectoryInput: { value: Schema.String },
	BlurredDirectoryInput: {},
	ToggledSetAsDefaultCheckbox: { checked: Schema.Boolean },
	ContinuedAfterSetupGuard: { hostId: Schema.String },
})
type Message = typeof HostDirectorySectionMessage.Type

// `form?.setValue('directory', value, { shouldValidate: true })`.
const ChangeDirectory = Command.make(
	'app/new-task-form/ChangeDirectory',
	{ args: { value: Schema.String } },
	({ value }) =>
		Effect.sync(() => {
			useNewTaskFormStore.getState().form?.setValue('directory', value, { shouldValidate: true })
			return Component.noop
		}),
)

// `guardSetup(...)`: `onContinue` may run at once or after the setup dialog, so the Command stays open until then.
const GuardCodingAgentSetup = Command.make(
	'app/new-task-form/GuardHostSetup',
	{
		args: {
			agent: Schema.Literals(['codelayer', 'fold']),
			provider: opaque<ProviderType>(),
			host: opaque<{ id: string; name: string; isColocated: boolean }>(),
			hostId: Schema.String,
		},
		stream: true,
	},
	({ agent, provider, host, hostId }) =>
		Stream.callback<Message>((queue) =>
			guardCodingAgentSetup({
				agent,
				provider,
				host,
				onContinue: () => {
					Queue.offerUnsafe(queue, HostDirectorySectionMessage.ContinuedAfterSetupGuard({ hostId }))
					Queue.endUnsafe(queue)
				},
				onCancel: () => {
					Queue.endUnsafe(queue)
				},
			}),
		),
)

// Format host name with alias.
const formatHostName = (aliases: HostAliases, host: { host_id: string; host_name: string | null }): string => {
	const shortKey = host.host_id?.substring(0, 6) ?? 'unknown'
	const alias = aliases?.find((candidate) => candidate.hostId === host.host_id)
	if (alias) {
		return `${alias.displayName} (${shortKey})`
	}
	return host.host_name ? `${host.host_name} (${shortKey})` : shortKey
}

// What `useEffectiveHost()` answers before its queries have rows.
const NO_HOSTS = {
	availableHosts: [] as EffectiveHost[],
	hostId: '',
	isColocated: false,
	localHostId: null as string | null,
}

export const HostDirectorySection = Html.component({
	name: 'HostDirectorySection',
	props: HostDirectorySectionProps,
	model: Schema.Struct({
		form: opaque<FormSnapshot | null>(),
		isSubmitting: Schema.Boolean,
		defaultDirectory: Schema.String,
		userId: Schema.NullOr(Schema.String),
		aliases: opaque<HostAliases>(),
		effectiveHost: Schema.NullOr(opaque<UseEffectiveHostResult>()),
		recentRead: opaque<RecentDirectoriesRead>(),
	}),
	message: HostDirectorySectionMessage,
	events: HostDirectorySectionEvents,
	restore: false,
}).make({
	init: () => ({
		form: readSnapshot(useNewTaskFormStore.getState().form),
		isSubmitting: useNewTaskFormStore.getState().submitState.isSubmitting,
		defaultDirectory: useSettingsStore.getState().defaultDirectory,
		userId: null,
		aliases: undefined,
		effectiveHost: null,
		recentRead: noLiveQueryRead(),
	}),
	update: {
		ChangedForm: ($, { form }) => $.evolve({ form }),
		ChangedSubmitting: ($, { isSubmitting }) => $.evolve({ isSubmitting }),
		ChangedDefaultDirectory: ($, { defaultDirectory }) => $.evolve({ defaultDirectory }),
		ChangedUser: ($, { userId }) => $.evolve({ userId }),
		ChangedHostAliases: ($, { aliases }) => $.evolve({ aliases }),
		ChangedEffectiveHost: ($, { host }) => $.evolve({ effectiveHost: host }),
		ChangedRecentDirectories: ($, { read }) => $.evolve({ recentRead: read }),
		PickedHostSelect: ($, { hostId }) => {
			const { availableHosts, localHostId } = $.model.effectiveHost ?? NO_HOSTS
			const nextHost = availableHosts.find((host) => host.host_id === hostId)
			const codingAgent = $.model.form?.codingAgent
			const provider = $.model.form?.provider
			if (!nextHost || provider === undefined || (codingAgent !== 'codelayer' && codingAgent !== 'fold')) {
				return $.emit(HostDirectorySectionEvents.PickedHost({ hostId }))
			}
			return $.run(
				GuardCodingAgentSetup.make({
					agent: codingAgent,
					provider,
					host: {
						id: hostId,
						name: formatHostName($.model.aliases, nextHost),
						isColocated: hostId === localHostId,
					},
					hostId,
				}),
			)
		},
		ContinuedAfterSetupGuard: ($, { hostId }) => $.emit(HostDirectorySectionEvents.PickedHost({ hostId })),
		UpdatedDirectoryInput: ($, { value }) =>
			$.evolve({ form: (form) => (form === null ? form : { ...form, directory: value }) }).run(
				ChangeDirectory.make({ value }),
			),
		BlurredDirectoryInput: ($) => $.emit(HostDirectorySectionEvents.BlurredDirectory()),
		ToggledSetAsDefaultCheckbox: ($, { checked }) =>
			$.emit(HostDirectorySectionEvents.ToggledSetAsDefault({ checked })),
	},
	subscriptions: ({ model }) => [
		Subscription.make(
			'new-task-form',
			zustandStream(useNewTaskFormStore, (state) => state.form).pipe(
				Stream.switchMap(formStream),
				Stream.map((form) => HostDirectorySectionMessage.ChangedForm({ form })),
			),
		),
		Subscription.make(
			'new-task-form-submitting',
			zustandStream(useNewTaskFormStore, (state) => state.submitState.isSubmitting).pipe(
				Stream.map((isSubmitting) => HostDirectorySectionMessage.ChangedSubmitting({ isSubmitting })),
			),
		),
		Subscription.make(
			'default-directory',
			zustandStream(useSettingsStore, (state) => state.defaultDirectory).pipe(
				Stream.map((defaultDirectory) =>
					HostDirectorySectionMessage.ChangedDefaultDirectory({ defaultDirectory }),
				),
			),
		),
		Subscription.make(
			'user',
			bridgeStream(AuthBridge).pipe(
				Stream.map((auth) => auth.user?.id ?? null),
				Stream.changes,
				Stream.map((userId) => HostDirectorySectionMessage.ChangedUser({ userId })),
			),
		),
		Subscription.make(
			'host-aliases',
			hostAliasesStream().pipe(
				Stream.map((result) => HostDirectorySectionMessage.ChangedHostAliases({ aliases: result.data })),
			),
		),
		Subscription.make(
			'effective-host',
			effectiveHostStream().pipe(
				Stream.map((host) => HostDirectorySectionMessage.ChangedEffectiveHost({ host })),
			),
		),
		Subscription.make('recent-directories', [model.effectiveHost?.hostId ?? '', model.userId], ([hostId, userId]) =>
			recentDirectoriesStream(hostId, userId).pipe(
				Stream.map((read) => HostDirectorySectionMessage.ChangedRecentDirectories({ read })),
			),
		),
	],
	view: (h, model) => {
		const { form, isSubmitting, defaultDirectory, aliases, recentRead } = model
		if (form === null) {
			return h.text('')
		}
		const { availableHosts, hostId, isColocated } = model.effectiveHost ?? NO_HOSTS
		const { directory } = form
		const recentDirectories = recentDirectoriesOf(recentRead.data)
		const showSetAsDefaultCheckbox = directory !== '' && directory !== defaultDirectory
		const useFilesystemDir = isDesktop() && isColocated
		const hasMultipleHosts = availableHosts.length > 1

		const directoryInput = useFilesystemDir
			? DirectorySearchInputWithFilesystem(h, {
					props: {
						value: directory,
						placeholder: 'Working directory...',
						recentDirectories,
						disabled: isSubmitting,
					},
					onEmit: {
						RequestedValue: ({ value }) => HostDirectorySectionMessage.UpdatedDirectoryInput({ value }),
						Confirmed: () => undefined,
						Validated: () => HostDirectorySectionMessage.BlurredDirectoryInput(),
					},
				})
			: // Remote directory input fallback.
				h.div.children(
					Input(h, { class: 'font-mono' })
						.attr('placeholder', 'Working directory...')
						.value(directory)
						.on('input', ({ value }) => HostDirectorySectionMessage.UpdatedDirectoryInput({ value }))
						.on('blur', HostDirectorySectionMessage.BlurredDirectoryInput()),
					isDesktop() && !isColocated
						? h.p
								.class('text-xs text-muted-foreground mt-1')
								.children('This is a remote host. Directory auto-complete is not available.')
						: null,
				)

		return h.div.class('contents').children(
			// Host picker - only shown when multiple hosts are available
			hasMultipleHosts &&
				Select(h, {
					key: 'host',
					props: {
						items: availableHosts.map((host) => ({
							value: host.host_id,
							label: formatHostName(aliases, host),
						})),
						value: hostId,
						id: 'host-picker-select',
						placeholder: 'Select a host...',
					},
					onEmit: {
						RequestedOpen: () => undefined,
						RequestedClose: () => undefined,
						Picked: ({ value }) => HostDirectorySectionMessage.PickedHostSelect({ hostId: value }),
					},
					view: (select) =>
						h.div.class('space-y-1').children(
							h.label
								.attr('for', 'host-picker-select')
								.class('text-xs uppercase tracking-wider text-muted-foreground flex items-center gap-1')
								.children(Icon(h, 'Monitor', Monitor, { class: 'h-3 w-3' }), ' Host'),
							SelectContent(h, select, {
								children: availableHosts.map((host) =>
									SelectItem(h, select, {
										value: host.host_id,
										children: [formatHostName(aliases, host)],
									}).key(getOnlineHostKey(host)),
								),
							}),
							SelectTrigger(h, select, { class: 'w-full', children: [SelectValue(h, select)] }),
						),
				}),
			// Directory field
			Field(h).children(
				FieldLabel(h).children('Directory'),
				directoryInput,
				FieldDescription(h).children('The repository or directory you want to work out of for this task'),
				showSetAsDefaultCheckbox &&
					h.div.class('flex items-center gap-2 mt-1').children(
						Checkbox(h, {
							key: 'set-as-default',
							id: 'v2-set-as-default-dir',
							checked: h.props.setAsDefault,
							onCheckedChange: (checked) =>
								HostDirectorySectionMessage.ToggledSetAsDefaultCheckbox({ checked }),
							disabled: isSubmitting,
						}),
						Label(h, { class: 'text-sm text-muted-foreground cursor-pointer' })
							.attr('for', 'v2-set-as-default-dir')
							.children('Set as default working directory for new tasks'),
					),
			),
		)
	},
})

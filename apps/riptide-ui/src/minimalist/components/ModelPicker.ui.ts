import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import {
	type ClaudeUsageLimits,
	mostConstrainedUsageWindow,
	usageLimitsRelevantToModel,
	usageWindowHasReset,
} from '@humanlayer/schemas/zod/host/usage-limits'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { Effect, Schema } from 'effect'
import { ChevronDown, ChevronRight, ShieldAlert, ShieldCheck, Terminal, Zap } from 'lucide'

import {
	type Agent,
	AGENT_NAMES,
	CODEX_SIGN_IN,
	type ComposerSettings,
	effortLabel,
	type ModelCatalog,
	type ModelOption,
	modelLabel,
	pickModel,
	splitModels,
} from '@/minimalist/lib/models'
import { PERMISSION_MODES, permissionLabel } from '@/minimalist/lib/status'

import { Menu, MenuItem, MenuLabel, MenuSeparator } from './Menu.ui'
import { UsageBars } from './UsageBars.ui'

const AGENTS: Agent[] = ['claude', 'codelayer']

const AgentName = Schema.Literals(AGENTS)

// The wrapper is `display: contents`: React drew the pill and its menu as two siblings, and a component's view is one node.
const Root = <Msg>(h: Html.H<Msg>) => h.div.style({ display: 'contents' })

/** Quiet until half the tightest window for this model is gone; amber past 80%, as the color rules ask. */
const UsageMeter = <Msg>(
	h: Html.H<Msg>,
	input: { readonly limits: ClaudeUsageLimits | null | undefined; readonly model: string },
) => {
	const worst = mostConstrainedUsageWindow(usageLimitsRelevantToModel(input.limits, input.model))
	if (!worst || usageWindowHasReset(worst.window) || worst.window.used_percent < 50) {
		return null
	}
	const used = Math.min(100, worst.window.used_percent)
	return h.span
		.class(`meter pill-meter${used >= 80 ? ' high' : ''}`)
		.attrs({
			title: `${Math.round(used)}% of Claude usage used`,
			'aria-label': `${Math.round(used)}% of Claude usage used`,
		})
		.children(h.i.style({ width: `${used}%` }))
}

export const ModelPickerProps = Schema.Struct({
	settings: opaque<ComposerSettings>(),
	catalog: opaque<ModelCatalog>(),
	/** The chosen host's Claude usage; the pill shows it once it matters. */
	usage: Schema.optional(
		Schema.Struct({ hostName: Schema.String, limits: opaque<ClaudeUsageLimits | null | undefined>() }),
	),
	/** True when the session's agent is fixed: the other agent's models start a hand-off (`RequestedHandoff`) instead of switching. */
	handoff: Schema.optional(Schema.Boolean),
	/** Why the other agent's models can't be picked right now. */
	handoffBlocked: Schema.optional(Schema.NullOr(Schema.String)),
})
export type ModelPickerProps = typeof ModelPickerProps.Type

export const ModelPickerEvents = UiSchema.TaggedEnum({
	RequestedSettings: { settings: opaque<ComposerSettings>() },
	RequestedHandoff: { model: opaque<ModelOption>() },
	RequestedToast: { text: Schema.String },
})

export const ModelPickerMessage = UiSchema.TaggedEnum({
	ClickedPill: {},
	RequestedCloseMenu: {},
	PickedModel: { agent: AgentName, value: Schema.String },
	ClickedMoreModels: { agent: AgentName },
	PickedEffort: { effort: Schema.String },
	ToggledFastMode: {},
	ClickedSetUpCodex: {},
	SucceededCopySignIn: {},
	FailedCopySignIn: {},
})

export const CopySignIn = Command.make('app/minimalist/CopyCodexSignIn', {}, () =>
	Effect.tryPromise(() => navigator.clipboard.writeText(CODEX_SIGN_IN)).pipe(
		Effect.match({
			onSuccess: () => ModelPickerMessage.SucceededCopySignIn(),
			onFailure: () => ModelPickerMessage.FailedCopySignIn(),
		}),
	),
)

/**
 * The model pill and its menu: models grouped by agent, effort, Codex's fast mode, and Claude
 * usage on the host. With `handoff`, the session's agent is fixed and the other agent's
 * models start a hand-off instead of switching. The settings are the caller's: a pick asks for them with `RequestedSettings`.
 *   ModelPicker(h, { props: { settings, catalog }, onEmit: { RequestedSettings: ({ settings }) => ..., ... } })
 */
export const ModelPicker = Html.component({
	name: 'MinimalistModelPicker',
	props: ModelPickerProps,
	model: Schema.Struct({ open: Schema.Boolean, expanded: Schema.Array(AgentName) }),
	message: ModelPickerMessage,
	events: ModelPickerEvents,
}).make({
	init: () => ({ open: false, expanded: [] }),
	update: {
		ClickedPill: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false, expanded: [] }),
		PickedModel: ($, { agent, value }) => {
			const { settings, catalog, handoff } = $.props
			const model = catalog.models.find((option) => option.agent === agent && option.value === value)
			if (!model) {
				return $.model
			}
			if (handoff !== true || agent === settings.agent) {
				return $.emit(ModelPickerEvents.RequestedSettings({ settings: pickModel(settings, model) }))
			}
			return $.evolve({ open: false }).emit(ModelPickerEvents.RequestedHandoff({ model }))
		},
		ClickedMoreModels: ($, { agent }) => $.evolve({ expanded: (current) => [...current, agent] }),
		PickedEffort: ($, { effort }) =>
			$.emit(ModelPickerEvents.RequestedSettings({ settings: { ...$.props.settings, effort } })),
		ToggledFastMode: ($) =>
			$.emit(
				ModelPickerEvents.RequestedSettings({
					settings: { ...$.props.settings, fastMode: !$.props.settings.fastMode },
				}),
			),
		ClickedSetUpCodex: ($) => $.evolve({ open: false }).run(CopySignIn.make({})),
		SucceededCopySignIn: ($) =>
			$.emit(
				ModelPickerEvents.RequestedToast({
					text: `Copied. Run it on ${$.props.usage?.hostName ?? 'the host'} to sign in to Codex.`,
				}),
			),
		FailedCopySignIn: ($) =>
			$.emit(
				ModelPickerEvents.RequestedToast({
					text: `Could not copy. Run ${CODEX_SIGN_IN} on ${$.props.usage?.hostName ?? 'the host'}.`,
				}),
			),
	},
	view: (h, model) => {
		const { settings, catalog, usage, handoff: fixedAgent, handoffBlocked } = h.props
		const anchorId = h.id('model-pill')
		const selected = catalog.models.find((option) => option.value === settings.model)
		const claudeUsage = settings.agent === 'claude' ? usage : undefined
		const currentEffort = settings.effort ?? selected?.defaultEffort

		const agentRows = AGENTS.flatMap((agent) => {
			const models = catalog.models.filter((option) => option.agent === agent)
			const handoff = fixedAgent === true && agent !== settings.agent
			const needsSignIn = agent === 'codelayer' && catalog.codexSignedOut
			if (models.length === 0 && !needsSignIn) {
				return []
			}
			const { featured, more } = splitModels(models, settings.model)
			const showMore = model.expanded.includes(agent)
			return [
				agent === AGENTS[0] ? null : MenuSeparator(h).key(`${agent}-separator`),
				MenuLabel(h)
					.key(`${agent}-label`)
					.children(handoff ? `Hand off to ${AGENT_NAMES[agent]}` : AGENT_NAMES[agent]),
				handoff && handoffBlocked ? h.div.key(`${agent}-note`).class('note').children(handoffBlocked) : null,
				...(showMore ? [...featured, ...more] : featured).map((option) =>
					MenuItem(h, {
						label: option.label,
						checked: settings.model === option.value,
						disabled: handoff && Boolean(handoffBlocked),
						onSelect: ModelPickerMessage.PickedModel({ agent, value: option.value }),
					}).key(`${agent}-${option.value}`),
				),
				more.length > 0 && !showMore
					? MenuItem(h, {
							icon: Icon(h, 'ChevronRight', ChevronRight, { class: 'i sm', strokeWidth: 1.6 }),
							label: `More ${AGENT_NAMES[agent]} models`,
							onSelect: ModelPickerMessage.ClickedMoreModels({ agent }),
						}).key(`${agent}-more`)
					: null,
				needsSignIn
					? MenuItem(h, {
							icon: Icon(h, 'Terminal', Terminal, { class: 'i sm', strokeWidth: 1.6 }),
							label: 'Set up Codex',
							onSelect: ModelPickerMessage.ClickedSetUpCodex(),
						}).key('setup-codex')
					: null,
			]
		})

		const effortRows =
			selected && selected.efforts.length > 0
				? [
						MenuSeparator(h).key('effort-separator'),
						MenuLabel(h)
							.key('effort-label')
							.children(settings.effort ? 'Effort' : `Effort · ${AGENT_NAMES[selected.agent]} default`),
						h.div
							.key('effort')
							.class('seg fill effort')
							.children(
								selected.efforts.map((effort) =>
									h.button
										.key(effort)
										.attrs({
											type: 'button',
											'aria-pressed': String(currentEffort === effort),
										})
										.class(currentEffort === effort ? 'on' : undefined)
										.on('click', ModelPickerMessage.PickedEffort({ effort }))
										.children(effortLabel(effort)),
								),
							),
					]
				: []

		const fastRow = selected?.fastMode
			? MenuItem(h, {
					icon: Icon(h, 'Zap', Zap, { class: 'i sm', strokeWidth: 1.6 }),
					label: 'Fast mode',
					checked: settings.fastMode,
					onSelect: ModelPickerMessage.ToggledFastMode(),
				}).key('fast-mode')
			: null

		const usageRows = claudeUsage
			? [
					MenuSeparator(h).key('usage-separator'),
					MenuLabel(h).key('usage-label').children(`Claude usage on ${claudeUsage.hostName}`),
					UsageBars(h, { limits: claudeUsage.limits }).key('usage'),
				]
			: []

		return Root(h).children(
			h.button
				.attrs({ type: 'button', id: anchorId })
				.class('pill')
				.on('click', ModelPickerMessage.ClickedPill())
				.children(
					h.b.children(modelLabel(catalog.models, settings.model)),
					settings.effort ? effortLabel(settings.effort) : null,
					settings.fastMode
						? Icon(h, 'Zap', Zap, { class: 'i sm', strokeWidth: 1.6 }).attrs({
								'aria-label': 'Fast mode',
								'aria-hidden': undefined,
							})
						: null,
					UsageMeter(h, { limits: claudeUsage?.limits, model: settings.model }),
					Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' }),
				),
			Menu(h, {
				props: { anchorId, open: model.open, placement: 'above-end', width: 300 },
				onEmit: { RequestedClose: () => ModelPickerMessage.RequestedCloseMenu() },
				slots: { body: [...agentRows, ...effortRows, fastRow, ...usageRows] },
			}),
		)
	},
})

export const PermissionPickerProps = Schema.Struct({
	settings: opaque<ComposerSettings>(),
	autoMode: Schema.Boolean,
})
export type PermissionPickerProps = typeof PermissionPickerProps.Type

export const PermissionPickerEvents = UiSchema.TaggedEnum({
	RequestedSettings: { settings: opaque<ComposerSettings>() },
})

export const PermissionPickerMessage = UiSchema.TaggedEnum({
	ClickedPill: {},
	RequestedCloseMenu: {},
	PickedMode: { value: Schema.String },
})

/** How actions get approved. Codex always runs without asking, and Auto needs a model that offers it. */
export const PermissionPicker = Html.component({
	name: 'MinimalistPermissionPicker',
	props: PermissionPickerProps,
	model: Schema.Struct({ open: Schema.Boolean }),
	message: PermissionPickerMessage,
	events: PermissionPickerEvents,
}).make({
	init: () => ({ open: false }),
	update: {
		ClickedPill: ($) => $.evolve({ open: true }),
		RequestedCloseMenu: ($) => $.evolve({ open: false }),
		PickedMode: ($, { value }) => {
			const mode = PERMISSION_MODES.find((entry) => entry.value === value)
			if (!mode) {
				return $.model
			}
			return $.evolve({ open: false }).emit(
				PermissionPickerEvents.RequestedSettings({
					settings: { ...$.props.settings, permissionsMode: mode.value },
				}),
			)
		},
	},
	view: (h, model) => {
		const { settings, autoMode } = h.props
		const anchorId = h.id('permission-pill')
		const bypass = settings.permissionsMode === 'bypass'
		const codex = settings.agent === 'codelayer'
		return Root(h).children(
			h.button
				.attrs({ type: 'button', id: anchorId })
				.class('pill')
				.on('click', PermissionPickerMessage.ClickedPill())
				.children(
					bypass
						? Icon(h, 'ShieldAlert', ShieldAlert, { class: 'i sm caution', strokeWidth: 1.6 })
						: Icon(h, 'ShieldCheck', ShieldCheck, { class: 'i sm', strokeWidth: 1.6 }),
					h.span.class(bypass ? 'caution' : undefined).children(permissionLabel(settings.permissionsMode)),
				),
			Menu(h, {
				props: { anchorId, open: model.open, placement: 'above-start', width: 300 },
				onEmit: { RequestedClose: () => PermissionPickerMessage.RequestedCloseMenu() },
				slots: {
					body: [
						MenuLabel(h)
							.key('label')
							.children(codex ? 'Codex always runs without asking' : 'How should actions be approved?'),
						...PERMISSION_MODES.map((mode) =>
							MenuItem(h, {
								label: h.span
									.class(mode.value === 'bypass' ? 'caution' : undefined)
									.children(mode.label),
								detail:
									mode.value === 'auto' && !autoMode && !codex
										? 'Not available with this model'
										: mode.description,
								checked: settings.permissionsMode === mode.value,
								disabled: codex ? mode.value !== 'bypass' : mode.value === 'auto' && !autoMode,
								onSelect: PermissionPickerMessage.PickedMode({ value: mode.value }),
							}).key(mode.value),
						),
					],
				},
			}),
		)
	},
})

import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Button } from '@humanlayer/ui/components/button.ui'
import {
	Command as PaletteCommand,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandRoot,
	CommandShortcut,
} from '@humanlayer/ui/components/command.ui'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { opaque } from '@humanlayer/ui/effect-ui/opaque'
import { cn } from '@humanlayer/ui/lib/utils'
import { Clock, Effect, Schema, Stream } from 'effect'
import { FolderKanban, List, Pause, Play, RotateCcw, Settings, Sparkles } from 'lucide'

const MAX_VISIBLE_RESULTS = 5
const DEFAULT_QUERY_TEXT = 'auth'

type PayloadMode = 'composite-value' | 'split-keywords'
type ChurnMode = 'none' | 'matched-sessions' | 'dataset-wide'

interface FakeTask {
	id: string
	name: string
	updatedAt: number
	searchText: string
}

interface FakeSession {
	id: string
	title: string
	summary: string
	prompt: string
	workingDirectory: string
	model: string
	taskName: string
	lastActivityAt: number
	searchText: string
	isMatching: boolean
	isLargePrompt: boolean
}

const ACTION_ITEMS = [
	{ id: 'create-session', label: 'Create Session', shortcut: 'C' },
	{ id: 'create-task', label: 'Create Task', shortcut: 'T' },
	{ id: 'settings', label: 'Settings', shortcut: 'S' },
	{ id: 'go-sessions', label: 'Go to Sessions', shortcut: 'G' },
	{ id: 'go-tasks', label: 'Go to Tasks', shortcut: 'A' },
	{ id: 'go-drafts', label: 'Go to Drafts', shortcut: 'D' },
	{ id: 'archive', label: 'Archive Session', shortcut: 'E' },
	{ id: 'starred', label: 'Starred Items', shortcut: 'R' },
] as const

const normalizeSearch = (value: string) => value.trim().toLowerCase()

const createLargePrompt = (sizeInChars: number, token: string) => {
	if (sizeInChars <= 0) {
		return `${token} short prompt`
	}
	const base = `${token} context block includes stack traces, notes, file paths, and reproduction hints. `
	let output = ''
	while (output.length < sizeInChars) {
		output += base
	}
	return output.slice(0, sizeInChars)
}

const makeFakeTasks = (count: number, queryText: string): FakeTask[] => {
	const normalizedQuery = normalizeSearch(queryText) || DEFAULT_QUERY_TEXT
	return Array.from({ length: count }, (_, index) => {
		const isMatching = index < 20
		const name = isMatching
			? `Auth recovery task ${index + 1} for ${normalizedQuery}`
			: `Background maintenance task ${index + 1}`
		const updatedAt = Date.now() - index * 1_000
		return {
			id: `task-${index + 1}`,
			name,
			updatedAt,
			searchText: normalizeSearch(name),
		}
	})
}

const makeFakeSessions = ({
	count,
	queryText,
	matchingSessionCount,
	largePromptChars,
}: {
	count: number
	queryText: string
	matchingSessionCount: number
	largePromptChars: number
}): FakeSession[] => {
	const normalizedQuery = normalizeSearch(queryText) || DEFAULT_QUERY_TEXT
	const largePromptCount = Math.min(Math.max(matchingSessionCount, MAX_VISIBLE_RESULTS), count)

	return Array.from({ length: count }, (_, index) => {
		const isMatching = index < Math.max(20, matchingSessionCount)
		const isLargePrompt = index < largePromptCount
		const title = isMatching
			? `Auth investigation session ${index + 1} for ${normalizedQuery}`
			: `Background sync session ${index + 1}`
		const summary = isMatching
			? `Triaging ${normalizedQuery} regression and approval churn`
			: `Routine infrastructure checks for unrelated workflows`
		const prompt = isLargePrompt
			? createLargePrompt(largePromptChars, `${normalizedQuery}-${index + 1}`)
			: `${normalizedQuery} short prompt ${index + 1}`
		const taskName = isMatching ? `Auth task ${index + 1}` : `General task ${index + 1}`
		const workingDirectory = `/Users/dev/projects/${isMatching ? 'auth-service' : 'ops-tools'}/${index + 1}`
		const model = index % 2 === 0 ? 'claude-opus-4-7' : 'claude-sonnet-5'
		const lastActivityAt = Date.now() - index * 750
		return {
			id: `session-${index + 1}`,
			title,
			summary,
			prompt,
			workingDirectory,
			model,
			taskName,
			lastActivityAt,
			searchText: normalizeSearch(`${title} ${summary} ${taskName}`),
			isMatching,
			isLargePrompt,
		}
	})
}

const computeVisibleTasks = (tasks: ReadonlyArray<FakeTask>, debouncedSearch: string) => {
	const normalizedSearch = normalizeSearch(debouncedSearch)
	const matches = normalizedSearch ? tasks.filter((task) => task.searchText.includes(normalizedSearch)) : tasks
	return [...matches].sort((left, right) => right.updatedAt - left.updatedAt).slice(0, MAX_VISIBLE_RESULTS)
}

const computeVisibleSessions = (sessions: ReadonlyArray<FakeSession>, debouncedSearch: string) => {
	const normalizedSearch = normalizeSearch(debouncedSearch)
	const matches = normalizedSearch
		? sessions.filter((session) => session.searchText.includes(normalizedSearch))
		: sessions
	return [...matches].sort((left, right) => right.lastActivityAt - left.lastActivityAt).slice(0, MAX_VISIBLE_RESULTS)
}

const getSessionValue = (session: FakeSession, payloadMode: PayloadMode) => {
	if (payloadMode === 'composite-value') {
		return `session-${session.id}-${session.title}-${session.summary}-${session.prompt}`
	}
	return session.id
}

const getSessionKeywords = (session: FakeSession, payloadMode: PayloadMode) => {
	if (payloadMode === 'composite-value') {
		return [session.taskName, session.workingDirectory, session.model]
	}
	return [session.title, session.summary, session.taskName, session.workingDirectory, session.model]
}

const TimingSummary = Schema.Struct({
	lastInputToPaintMs: Schema.NullOr(Schema.Number),
	worstInputToPaintMs: Schema.NullOr(Schema.Number),
	meanInputToPaintMs: Schema.NullOr(Schema.Number),
	lastRefreshToPaintMs: Schema.NullOr(Schema.Number),
	worstRefreshToPaintMs: Schema.NullOr(Schema.Number),
	meanRefreshToPaintMs: Schema.NullOr(Schema.Number),
	inputSampleCount: Schema.Number,
	refreshSampleCount: Schema.Number,
})
type TimingSummary = typeof TimingSummary.Type

const EMPTY_TIMING: TimingSummary = {
	lastInputToPaintMs: null,
	worstInputToPaintMs: null,
	meanInputToPaintMs: null,
	lastRefreshToPaintMs: null,
	worstRefreshToPaintMs: null,
	meanRefreshToPaintMs: null,
	inputSampleCount: 0,
	refreshSampleCount: 0,
}

const getInterpretation = ({
	payloadMode,
	largePromptChars,
	churnMode,
	timing,
}: {
	payloadMode: PayloadMode
	largePromptChars: number
	churnMode: ChurnMode
	timing: TimingSummary
}) => {
	const worstInput = timing.worstInputToPaintMs ?? 0
	const worstRefresh = timing.worstRefreshToPaintMs ?? 0
	if (worstInput > 100 && payloadMode === 'composite-value' && largePromptChars > 0) {
		return 'Large matched session payloads look like the likely source of input lag.'
	}
	if (worstRefresh > 100 && churnMode !== 'none') {
		return 'High-churn result replacement is amplifying repaint cost.'
	}
	if (worstInput < 16 && worstRefresh < 16) {
		return 'This scenario looks healthy; large dataset alone is not causing visible lag.'
	}
	if (worstInput > 50) {
		return 'Typing is noticeably delayed; compare against split-keywords mode to isolate cmdk payload cost.'
	}
	return 'This scenario is mildly degraded; compare against the churn and payload toggles.'
}

const updateTimingSample = (previous: number | null, next: number) => {
	if (previous === null) {
		return next
	}
	return previous > next ? previous : next
}

const formatMs = (value: number | null) => {
	if (value === null) {
		return '--'
	}
	return `${value.toFixed(1)}ms`
}

const buildMean = (total: number, count: number) => {
	if (count === 0) {
		return null
	}
	return total / count
}

const applySessionChurn = ({
	sessions,
	churnMode,
	rotation,
	now,
}: {
	sessions: ReadonlyArray<FakeSession>
	churnMode: ChurnMode
	rotation: number
	now: number
}) => {
	if (churnMode === 'none' || sessions.length === 0) {
		return sessions
	}

	const nextSessions = sessions.map((session) => ({ ...session }))
	const candidateIndexes = nextSessions
		.map((session, index) => ({ session, index }))
		.filter(({ session }) => (churnMode === 'matched-sessions' ? session.isMatching : true))
		.map(({ index }) => index)

	if (candidateIndexes.length === 0) {
		return nextSessions
	}

	const windowSize = Math.min(churnMode === 'matched-sessions' ? 4 : 12, candidateIndexes.length)
	for (let offset = 0; offset < windowSize; offset += 1) {
		const candidateIndex = candidateIndexes[(rotation + offset) % candidateIndexes.length]
		if (candidateIndex === undefined) {
			continue
		}
		const current = nextSessions[candidateIndex]
		if (current === undefined) {
			continue
		}
		const jitter = offset * 7
		nextSessions[candidateIndex] = {
			...current,
			lastActivityAt: now + jitter,
		}
	}

	return nextSessions
}

export const CommandPaletteHarnessProps = Schema.Struct({
	taskCount: Schema.optional(Schema.Number),
	sessionCount: Schema.optional(Schema.Number),
	largePromptChars: Schema.optional(Schema.Number),
	matchingSessionCount: Schema.optional(Schema.Number),
	payloadMode: Schema.optional(Schema.Literals(['composite-value', 'split-keywords'])),
	churnMode: Schema.optional(Schema.Literals(['none', 'matched-sessions', 'dataset-wide'])),
	churnIntervalMs: Schema.optional(Schema.Number),
	churnOnMount: Schema.optional(Schema.Boolean),
	simulateDebounceMs: Schema.optional(Schema.Number),
	queryText: Schema.optional(Schema.String),
	autoTypeCadenceMs: Schema.optional(Schema.Number),
	autoTypeOnMount: Schema.optional(Schema.Boolean),
	showPromptPreview: Schema.optional(Schema.Boolean),
})

const CommandPaletteHarnessModel = Schema.Struct({
	tasks: opaque<ReadonlyArray<FakeTask>>(),
	sessions: opaque<ReadonlyArray<FakeSession>>(),
	visibleTasks: opaque<ReadonlyArray<FakeTask>>(),
	visibleSessions: opaque<ReadonlyArray<FakeSession>>(),
	visibleSignature: Schema.String,
	search: Schema.String,
	debouncedSearch: Schema.String,
	autoTyping: Schema.Boolean,
	autoTypeStarted: Schema.Boolean,
	churnActive: Schema.Boolean,
	churnTick: Schema.Number,
	churnRotation: Schema.Number,
	selectedItem: Schema.NullOr(Schema.String),
	timing: TimingSummary,
	inputTotal: Schema.Number,
	refreshTotal: Schema.Number,
	// performance.now() of the debounce or churn that has not been painted yet
	pendingRefreshStart: Schema.NullOr(Schema.Number),
})
type CommandPaletteHarnessModel = typeof CommandPaletteHarnessModel.Type

const CommandPaletteHarnessMessage = UiSchema.TaggedEnum({
	TypedSearch: { search: Schema.String },
	ElapsedDebounce: { at: Schema.Number },
	TickedChurn: { at: Schema.Number, now: Schema.Number },
	BeganAutoTyping: {},
	TypedAutoQuery: { index: Schema.Number },
	RequestedAutoTypeOnMount: {},
	ClickedAutoType: {},
	ClickedChurn: {},
	ClickedResetQuery: {},
	PickedItem: { value: Schema.String },
	CompletedMeasureInputPaint: { delta: Schema.Number },
	CompletedMeasureRefreshPaint: { delta: Schema.Number },
})

const nextFrame = Effect.callback<void>((resume) => {
	const frame = requestAnimationFrame(() => resume(Effect.void))
	return Effect.sync(() => cancelAnimationFrame(frame))
})

// recordInputPaint: from the keystroke to the next frame.
const MeasureInputPaint = Command.make('app/storybook/MeasureInputPaint', {}, () =>
	Effect.sync(() => performance.now()).pipe(
		Effect.tap(() => nextFrame),
		Effect.map((startedAt) =>
			CommandPaletteHarnessMessage.CompletedMeasureInputPaint({ delta: performance.now() - startedAt }),
		),
	),
)

// The refresh effect: from the debounce or churn that was waiting to the next frame after the visible rows changed.
const MeasureRefreshPaint = Command.make(
	'app/storybook/MeasureRefreshPaint',
	{ args: { startedAt: Schema.Number } },
	({ startedAt }) =>
		nextFrame.pipe(
			Effect.map(() =>
				CommandPaletteHarnessMessage.CompletedMeasureRefreshPaint({ delta: performance.now() - startedAt }),
			),
		),
)

const visibleSignatureOf = (
	debouncedSearch: string,
	visibleTasks: ReadonlyArray<FakeTask>,
	visibleSessions: ReadonlyArray<FakeSession>,
) =>
	[
		debouncedSearch,
		visibleTasks.map((task) => `${task.id}:${task.updatedAt}`).join(','),
		visibleSessions.map((session) => `${session.id}:${session.lastActivityAt}`).join(','),
	].join('|')

const initialQueryText = (props: typeof CommandPaletteHarnessProps.Type) => props.queryText ?? DEFAULT_QUERY_TEXT

// What the visible rows become when the sessions or the debounced search change, and whether a pending refresh now
// reaches the screen: the React version measured it in an effect on the visible signature.
const derive = (
	model: CommandPaletteHarnessModel,
	change: {
		readonly sessions: ReadonlyArray<FakeSession>
		readonly debouncedSearch: string
		readonly pendingRefreshStart: number | null
		readonly tasksChanged: boolean
	},
) => {
	const visibleTasks = change.tasksChanged
		? computeVisibleTasks(model.tasks, change.debouncedSearch)
		: model.visibleTasks
	const visibleSessions = computeVisibleSessions(change.sessions, change.debouncedSearch)
	const visibleSignature = visibleSignatureOf(change.debouncedSearch, visibleTasks, visibleSessions)
	const changed = visibleSignature !== model.visibleSignature
	return {
		fields: {
			sessions: change.sessions,
			debouncedSearch: change.debouncedSearch,
			visibleTasks,
			visibleSessions,
			visibleSignature,
			pendingRefreshStart: changed ? null : change.pendingRefreshStart,
		},
		measure: changed ? change.pendingRefreshStart : null,
	}
}

const selectedIdOf = (value: string, visibleSessions: ReadonlyArray<FakeSession>, payloadMode: PayloadMode) =>
	visibleSessions.find((session) => getSessionValue(session, payloadMode) === value)?.id ?? value

const churnStateOf = (churnMode: ChurnMode, churnActive: boolean) => {
	if (churnMode === 'none') {
		return 'disabled'
	}
	return churnActive ? 'running' : 'paused'
}

const churnButtonLabel = (churnMode: ChurnMode, churnActive: boolean) => {
	if (churnMode === 'none') {
		return 'No churn configured'
	}
	return churnActive ? 'Pause churn' : 'Start churn'
}

const CHURN_DESCRIPTIONS = new Map<ChurnMode, string>([
	['none', 'No synthetic last-activity updates. This is the clean fuzzy-finding isolation pass.'],
	[
		'matched-sessions',
		'Only matching sessions get their lastActivityAt bumped, forcing the visible top-5 session rows to reshuffle during typing.',
	],
	[
		'dataset-wide',
		'The whole dataset churns. This emulates noisy session activity across the broader app and forces repeated top-result recalculation.',
	],
])

const debounceStream = (simulateDebounceMs: number) =>
	(simulateDebounceMs <= 0 ? Effect.void : Effect.sleep(`${simulateDebounceMs} millis`)).pipe(
		Effect.andThen(Effect.sync(() => performance.now())),
		Effect.map((at) => CommandPaletteHarnessMessage.ElapsedDebounce({ at })),
		Stream.fromEffect,
	)

const churnStream = (churnIntervalMs: number) =>
	Stream.tick(`${churnIntervalMs} millis`).pipe(
		Stream.drop(1),
		Stream.mapEffect(() =>
			Clock.currentTimeMillis.pipe(
				Effect.map((now) => CommandPaletteHarnessMessage.TickedChurn({ at: performance.now(), now })),
			),
		),
	)

const autoTypeStream = (autoTypeCadenceMs: number, queryLength: number) =>
	Stream.make(CommandPaletteHarnessMessage.BeganAutoTyping()).pipe(
		Stream.concat(
			Stream.range(1, Math.max(1, queryLength)).pipe(
				Stream.mapEffect((index) =>
					Effect.sleep(`${autoTypeCadenceMs} millis`).pipe(
						Effect.as(CommandPaletteHarnessMessage.TypedAutoQuery({ index })),
					),
				),
			),
		),
	)

const DebugMetric = <Msg>(h: Html.H<Msg>, input: { readonly label: string; readonly value: string }) =>
	h.div
		.class('rounded border bg-background/80 px-2 py-1')
		.children(
			h.div.class('text-[10px] uppercase tracking-wide text-muted-foreground').children(input.label),
			h.div.class('font-mono text-xs text-foreground').children(input.value),
		)

const INFO_CARD = 'rounded-xl border bg-muted/30 p-3 text-sm text-muted-foreground'
const SECTION_LABEL = 'text-xs font-medium uppercase tracking-[0.22em] text-muted-foreground'

// The port of `CommandPaletteHarness`. Draw it as `CommandPaletteHarness(h, { props })` with the same props as the React
// component. The React version reset its state when the dataset props changed: re-key the island on them instead.
export const CommandPaletteHarness = Html.component({
	name: 'CommandPaletteHarness',
	props: CommandPaletteHarnessProps,
	model: CommandPaletteHarnessModel,
	message: CommandPaletteHarnessMessage,
}).make({
	init: ($) => {
		const queryText = initialQueryText($.props)
		const tasks = makeFakeTasks($.props.taskCount ?? 1_000, queryText)
		const sessions = makeFakeSessions({
			count: $.props.sessionCount ?? 1_000,
			queryText,
			matchingSessionCount: $.props.matchingSessionCount ?? 8,
			largePromptChars: $.props.largePromptChars ?? 25_000,
		})
		const visibleTasks = computeVisibleTasks(tasks, '')
		const visibleSessions = computeVisibleSessions(sessions, '')
		return $.set({
			tasks,
			sessions,
			visibleTasks,
			visibleSessions,
			visibleSignature: visibleSignatureOf('', visibleTasks, visibleSessions),
			search: '',
			debouncedSearch: '',
			autoTyping: false,
			autoTypeStarted: false,
			churnActive: ($.props.churnOnMount ?? false) && ($.props.churnMode ?? 'none') !== 'none',
			churnTick: 0,
			churnRotation: 0,
			selectedItem: null,
			timing: EMPTY_TIMING,
			inputTotal: 0,
			refreshTotal: 0,
			pendingRefreshStart: null,
		})
	},
	update: {
		TypedSearch: ($, { search }) => $.evolve({ search }).run(MeasureInputPaint.make()),
		ElapsedDebounce: ($, { at }) => {
			const next = derive($.model, {
				sessions: $.model.sessions,
				debouncedSearch: $.model.search,
				pendingRefreshStart: at,
				tasksChanged: true,
			})
			const step = $.evolve(next.fields)
			return next.measure === null ? step : step.run(MeasureRefreshPaint.make({ startedAt: next.measure }))
		},
		TickedChurn: ($, { at, now }) => {
			const churnRotation = $.model.churnRotation + 1
			const next = derive($.model, {
				sessions: applySessionChurn({
					sessions: $.model.sessions,
					churnMode: $.props.churnMode ?? 'none',
					rotation: churnRotation,
					now,
				}),
				debouncedSearch: $.model.debouncedSearch,
				pendingRefreshStart: at,
				tasksChanged: false,
			})
			const step = $.evolve({ ...next.fields, churnRotation, churnTick: (tick) => tick + 1 })
			return next.measure === null ? step : step.run(MeasureRefreshPaint.make({ startedAt: next.measure }))
		},
		BeganAutoTyping: ($) => {
			const next = derive($.model, {
				sessions: $.model.sessions,
				debouncedSearch: '',
				pendingRefreshStart: $.model.pendingRefreshStart,
				tasksChanged: true,
			})
			const step = $.evolve({ ...next.fields, search: '' })
			return next.measure === null ? step : step.run(MeasureRefreshPaint.make({ startedAt: next.measure }))
		},
		TypedAutoQuery: ($, { index }) => {
			const query = initialQueryText($.props)
			return $.evolve({ search: query.slice(0, index), autoTyping: index < query.length }).run(
				MeasureInputPaint.make(),
			)
		},
		RequestedAutoTypeOnMount: ($) => $.evolve({ autoTypeStarted: true, autoTyping: true }),
		ClickedAutoType: ($) => $.evolve({ autoTyping: !$.model.autoTyping }),
		ClickedChurn: ($) => $.evolve({ churnActive: !$.model.churnActive }),
		ClickedResetQuery: ($) => {
			const next = derive($.model, {
				sessions: $.model.sessions,
				debouncedSearch: '',
				pendingRefreshStart: $.model.pendingRefreshStart,
				tasksChanged: true,
			})
			const step = $.evolve({
				...next.fields,
				autoTyping: false,
				churnActive: false,
				selectedItem: null,
				search: '',
			})
			return next.measure === null ? step : step.run(MeasureRefreshPaint.make({ startedAt: next.measure }))
		},
		PickedItem: ($, { value }) =>
			$.evolve({
				selectedItem: selectedIdOf(value, $.model.visibleSessions, $.props.payloadMode ?? 'composite-value'),
			}),
		CompletedMeasureInputPaint: ($, { delta }) => {
			const inputTotal = $.model.inputTotal + delta
			const inputSampleCount = $.model.timing.inputSampleCount + 1
			return $.evolve({
				inputTotal,
				timing: (timing) => ({
					...timing,
					lastInputToPaintMs: delta,
					worstInputToPaintMs: updateTimingSample(timing.worstInputToPaintMs, delta),
					meanInputToPaintMs: buildMean(inputTotal, inputSampleCount),
					inputSampleCount,
				}),
			})
		},
		CompletedMeasureRefreshPaint: ($, { delta }) => {
			const refreshTotal = $.model.refreshTotal + delta
			const refreshSampleCount = $.model.timing.refreshSampleCount + 1
			return $.evolve({
				refreshTotal,
				timing: (timing) => ({
					...timing,
					lastRefreshToPaintMs: delta,
					worstRefreshToPaintMs: updateTimingSample(timing.worstRefreshToPaintMs, delta),
					meanRefreshToPaintMs: buildMean(refreshTotal, refreshSampleCount),
					refreshSampleCount,
				}),
			})
		},
	},
	subscriptions: ({ model, props }) => {
		const churnMode = props.churnMode ?? 'none'
		return [
			Subscription.make(
				'debounce-search',
				[model.search, props.simulateDebounceMs ?? 150],
				([, simulateDebounceMs]) => debounceStream(simulateDebounceMs),
			),
			churnMode !== 'none' &&
				model.churnActive &&
				Subscription.make('churn-sessions', [churnMode, props.churnIntervalMs ?? 250], ([, churnIntervalMs]) =>
					churnStream(churnIntervalMs),
				),
			props.autoTypeOnMount === true &&
				!model.autoTypeStarted &&
				Subscription.make(
					'auto-type-on-mount',
					Stream.make(CommandPaletteHarnessMessage.RequestedAutoTypeOnMount()),
				),
			model.autoTyping &&
				Subscription.make(
					'auto-type-query',
					[props.autoTypeCadenceMs ?? 50, initialQueryText(props).length],
					([autoTypeCadenceMs, queryLength]) => autoTypeStream(autoTypeCadenceMs, queryLength),
				),
		]
	},
	view: (h, model) => {
		const {
			taskCount = 1_000,
			sessionCount = 1_000,
			largePromptChars = 25_000,
			payloadMode = 'composite-value',
			churnMode = 'none',
			churnIntervalMs = 250,
			showPromptPreview = false,
		} = h.props
		const { visibleTasks, visibleSessions, timing, search, debouncedSearch, churnActive, autoTyping } = model

		const renderedSearchableChars =
			visibleTasks.reduce((total, task) => total + task.name.length + task.id.length, 0) +
			visibleSessions.reduce((total, session) => {
				const valueChars = getSessionValue(session, payloadMode).length
				const keywordChars = getSessionKeywords(session, payloadMode).join(' ').length
				return total + valueChars + keywordChars
			}, 0)
		const interpretation = getInterpretation({ payloadMode, largePromptChars, churnMode, timing })
		const selectedSession = visibleSessions.find((session) => session.id === model.selectedItem) ?? null
		const churnState = churnStateOf(churnMode, churnActive)

		const paletteItems = [
			...ACTION_ITEMS.map((action) => ({ value: action.id, group: 'Actions' })),
			...visibleTasks.map((task) => ({ value: task.id, keywords: [task.name], group: 'Tasks' })),
			...visibleSessions.map((session) => ({
				value: getSessionValue(session, payloadMode),
				keywords: getSessionKeywords(session, payloadMode),
				group: 'Sessions',
			})),
		]
		const actionsById = new Map<string, (typeof ACTION_ITEMS)[number]>(
			ACTION_ITEMS.map((action) => [action.id, action]),
		)
		const tasksById = new Map(visibleTasks.map((task) => [task.id, task]))
		const sessionsByValue = new Map(
			visibleSessions.map((session) => [getSessionValue(session, payloadMode), session]),
		)

		return h.div
			.class(
				'min-h-[840px] w-full bg-[radial-gradient(circle_at_top,_rgba(120,119,198,0.08),_transparent_45%),linear-gradient(180deg,_rgba(255,255,255,0.92),_rgba(248,250,252,0.96))] p-6',
			)
			.children(
				h.div.class('mx-auto flex max-w-6xl flex-col gap-4').children(
					h.div.class('rounded-2xl border bg-background/95 p-4 shadow-sm').children(
						h.div.class('flex flex-wrap items-start justify-between gap-4').children(
							h.div
								.class('space-y-1')
								.children(
									h.div
										.class('text-xs font-medium uppercase tracking-[0.22em] text-muted-foreground')
										.children('Fuzzy-Finding Isolation Harness'),
									h.h2
										.class('text-xl font-semibold text-foreground')
										.children('Command Palette repro harness'),
									h.p
										.class('max-w-3xl text-sm text-muted-foreground')
										.children(
											'This harness keeps the visible result cap fixed at 5 tasks and 5 sessions while varying the backing dataset size, prompt-search scope, matched prompt size, and synthetic last-activity churn.',
										),
								),
							h.div.class('flex flex-wrap gap-2').children(
								Button(h, { type: 'button', variant: 'outline' })
									.on('click', CommandPaletteHarnessMessage.ClickedAutoType())
									.children(
										autoTyping
											? Icon(h, 'Pause', Pause, { class: 'mr-2 h-4 w-4' })
											: Icon(h, 'Play', Play, { class: 'mr-2 h-4 w-4' }),
										autoTyping ? 'Stop auto type' : 'Auto type query',
									),
								Button(h, { type: 'button', variant: 'outline' })
									.disabled(churnMode === 'none')
									.on('click', CommandPaletteHarnessMessage.ClickedChurn())
									.children(
										churnActive
											? Icon(h, 'Pause', Pause, { class: 'mr-2 h-4 w-4' })
											: Icon(h, 'Play', Play, { class: 'mr-2 h-4 w-4' }),
										churnButtonLabel(churnMode, churnActive),
									),
								Button(h, { type: 'button', variant: 'ghost' })
									.on('click', CommandPaletteHarnessMessage.ClickedResetQuery())
									.children(
										Icon(h, 'RotateCcw', RotateCcw, { class: 'mr-2 h-4 w-4' }),
										'Reset query',
									),
							),
						),
						h.div.class('mt-4 grid gap-2 md:grid-cols-4 xl:grid-cols-6').children(
							DebugMetric(h, {
								label: 'Dataset',
								value: `${taskCount} tasks / ${sessionCount} sessions`,
							}),
							DebugMetric(h, {
								label: 'Rendered',
								value: `${visibleTasks.length} tasks / ${visibleSessions.length} sessions`,
							}),
							DebugMetric(h, { label: 'Payload mode', value: payloadMode }),
							DebugMetric(h, {
								label: 'Prompt size',
								value: `${largePromptChars.toLocaleString()} chars`,
							}),
							DebugMetric(h, { label: 'Churn', value: `${churnMode} @ ${churnIntervalMs}ms` }),
							DebugMetric(h, { label: 'Churn state', value: churnState }),
							DebugMetric(h, {
								label: 'Searchable chars',
								value: renderedSearchableChars.toLocaleString(),
							}),
							DebugMetric(h, { label: 'Query', value: search || '(empty)' }),
							DebugMetric(h, { label: 'Debounced query', value: debouncedSearch || '(empty)' }),
							DebugMetric(h, {
								label: 'Input latency',
								value: `${formatMs(timing.lastInputToPaintMs)} / worst ${formatMs(timing.worstInputToPaintMs)}`,
							}),
							DebugMetric(h, {
								label: 'Refresh latency',
								value: `${formatMs(timing.lastRefreshToPaintMs)} / worst ${formatMs(timing.worstRefreshToPaintMs)}`,
							}),
							DebugMetric(h, {
								label: 'Means',
								value: `${formatMs(timing.meanInputToPaintMs)} input / ${formatMs(timing.meanRefreshToPaintMs)} refresh`,
							}),
							DebugMetric(h, { label: 'Churn tick', value: model.churnTick.toString() }),
						),
						h.div
							.class('mt-4 rounded-xl border border-dashed bg-muted/30 p-3 text-sm text-muted-foreground')
							.children(
								Icon(h, 'Sparkles', Sparkles, {
									class: 'mr-2 inline h-4 w-4 align-text-bottom text-foreground',
								}),
								interpretation,
							),
					),
					h.div.class('grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]').children(
						h.div.class('rounded-2xl border bg-background/95 p-4 shadow-sm').children(
							PaletteCommand(h, {
								props: { items: paletteItems, search },
								onEmit: {
									Typed: ({ search }) => CommandPaletteHarnessMessage.TypedSearch({ search }),
									Picked: ({ value }) => CommandPaletteHarnessMessage.PickedItem({ value }),
									Highlighted: () => undefined,
								},
								view: (command) =>
									CommandRoot(h, command, {
										class: 'overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-sm',
									}).children(
										CommandInput(h, command, {
											placeholder: 'Type to simulate Cmd+K filtering...',
										}),
										CommandList(h, command, {
											class: 'max-h-[540px]',
											children: [
												CommandEmpty(h, command, {
													children: [
														'No results for the current raw input. Wait for debounce or adjust the payload mode.',
													],
												}),
												...command.layout.map((segment) =>
													CommandGroup(h, {
														group: segment.group ?? 'Actions',
														heading: segment.group ?? undefined,
														children: segment.items.map((item) => {
															const action = actionsById.get(item.value)
															if (action !== undefined) {
																return CommandItem(h, command, {
																	value: action.id,
																	children: [
																		Icon(h, 'Settings', Settings, {
																			class: 'mr-2 h-4 w-4',
																		}),
																		h.span.children(action.label),
																		CommandShortcut(h).children(action.shortcut),
																	],
																}).key(action.id)
															}
															const task = tasksById.get(item.value)
															if (task !== undefined) {
																return CommandItem(h, command, {
																	value: task.id,
																	children: [
																		Icon(h, 'FolderKanban', FolderKanban, {
																			class: 'mr-2 h-4 w-4 shrink-0',
																		}),
																		h.span.class('truncate').children(task.name),
																	],
																}).key(task.id)
															}
															const session = sessionsByValue.get(item.value)
															if (session === undefined) {
																return undefined
															}
															return CommandItem(h, command, {
																value: item.value,
																children: [
																	Icon(h, 'List', List, {
																		class: 'mr-2 h-4 w-4 shrink-0',
																	}),
																	h.div
																		.class('flex min-w-0 flex-1 items-center gap-2')
																		.children(
																			h.span
																				.class('truncate')
																				.children(session.title),
																			h.span
																				.class(
																					cn(
																						'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide',
																						session.isLargePrompt
																							? 'bg-orange-100 text-orange-700'
																							: 'bg-muted text-muted-foreground',
																					),
																				)
																				.children(
																					session.isLargePrompt
																						? 'huge prompt'
																						: 'short prompt',
																				),
																		),
																],
															}).key(session.id)
														}),
													}).key(segment.group ?? 'Actions'),
												),
											],
										}),
									),
							}),
						),
						h.div
							.class('rounded-2xl border bg-background/95 p-4 shadow-sm')
							.children(
								h.div
									.class('space-y-3')
									.children(
										h.div.children(
											h.div.class(SECTION_LABEL).children('How this scenario works'),
											h.p
												.class('mt-2 text-sm text-muted-foreground')
												.children(
													`The backing store is large, but only the top ${MAX_VISIBLE_RESULTS} matching tasks and sessions are rendered. Cmdk still filters the rendered set using the raw input while the visible rows update off the debounced query.`,
												),
										),
										h.div
											.class(INFO_CARD)
											.children(
												h.div.class('font-medium text-foreground').children('Isolation target'),
												h.div
													.class('mt-1')
													.children(
														payloadMode === 'composite-value'
															? 'This intentionally mimics the risky behavior: session value includes the full prompt payload. Compare this against split-keywords to see why prompt text should not be handed to cmdk.'
															: 'This mirrors the intended production fix: session value stays as a small stable ID and prompt text is excluded from the cmdk payload.',
													),
											),
										h.div
											.class(INFO_CARD)
											.children(
												h.div
													.class('font-medium text-foreground')
													.children('Prompt search scope'),
												h.div
													.class('mt-1')
													.children(
														'The production palette now searches title and summary only. This harness keeps the prompt payload available in the fake data so we can see that excluding it from cmdk made the big difference.',
													),
											),
										h.div
											.class(INFO_CARD)
											.children(
												h.div.class('font-medium text-foreground').children('Churn model'),
												h.div.class('mt-1').children(CHURN_DESCRIPTIONS.get(churnMode) ?? ''),
												h.div
													.class('mt-2 text-xs font-mono text-foreground')
													.children('State: ', churnState),
											),
										h.div
											.class(INFO_CARD)
											.children(
												h.div.class('font-medium text-foreground').children('Selected item'),
												h.div
													.class('mt-1 font-mono text-xs text-foreground')
													.children(model.selectedItem ?? 'Nothing selected yet'),
											),
										showPromptPreview && selectedSession
											? h.div
													.class('rounded-xl border bg-muted/20 p-3')
													.children(
														h.div
															.class(SECTION_LABEL)
															.children('Selected session prompt preview'),
														h.pre
															.class(
																'mt-2 max-h-[240px] overflow-auto whitespace-pre-wrap break-words rounded border bg-background p-2 text-[11px] text-muted-foreground',
															)
															.children(
																selectedSession.prompt.slice(0, 2_000),
																selectedSession.prompt.length > 2_000
																	? '\n\n...[truncated]'
																	: undefined,
															),
													)
											: undefined,
									),
							),
					),
				),
			)
	},
})

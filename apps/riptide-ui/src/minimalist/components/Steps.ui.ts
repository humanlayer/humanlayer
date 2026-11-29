import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Icon } from '@humanlayer/ui/effect-ui/icon'
import { Check, ChevronDown, ChevronRight, Square, X } from 'lucide'

import { StepGlyph } from '@/minimalist/components/icons.ui'
import { Prose } from '@/minimalist/components/Prose.ui'
import { formatDuration, plural, text } from '@/minimalist/lib/format'
import { isEditTool, summarizeStep } from '@/minimalist/lib/tools'
import {
	groupSteps,
	normalizeToolName,
	readDenial,
	type Step,
	type StepGroup,
	type ToolStep,
} from '@/minimalist/lib/transcript'
import { isSyntheticSkillPromptMessage } from '@/utils/sidebar-transforms'

type Kids<Msg> = ReadonlyArray<View.Content<Msg, never> | string | false | null | undefined>

// What the steps need from the component that draws them. React rows each held their own `open`; a row is a fragment (a
// button and its detail are siblings), which a component cannot be, so the owner holds the set of open rows and each
// click asks it to toggle one. Rows are keyed `explore:<group id>` and `step:<step id>`; `toggledStep` flips one.
export interface StepsContext<Msg> {
	readonly open: ReadonlySet<string>
	readonly onToggle: (key: string) => Msg
	// A failed copy in a markdown block asks for a toast (`Prose`'s `RequestedToast`).
	readonly onToast: (text: string) => Msg
}

export const toggledStep = (open: ReadonlySet<string>, key: string): ReadonlySet<string> => {
	const next = new Set(open)
	if (next.has(key)) {
		next.delete(key)
	} else {
		next.add(key)
	}
	return next
}

const exploreKey = (group: { readonly id: string }) => `explore:${group.id}`
const stepKey = (step: { readonly id: string }) => `step:${step.id}`

const firstLine = (value: string): string => {
	const line = value.trim().split('\n')[0] ?? ''
	return line.length > 140 ? `${line.slice(0, 140)}…` : line
}

const truncate = (value: string, max: number): string =>
	value.length > max ? `${value.slice(0, max)}\n… ${plural(value.length - max, 'more character')}` : value

const proseOf = <Msg>(h: Html.H<Msg>, context: StepsContext<Msg>, key: string, value: string) =>
	Prose(h, {
		key: `steps:${key}`,
		props: { text: value },
		onEmit: { RequestedToast: ({ text: toast }) => context.onToast(toast) },
	})

/**
 * An agent's steps, one row each, with runs of reads and searches folded into "Explored". Returns the rows (a row can be
 * a button with its detail below it), for the caller to spread into the element that holds them, as `div.steps`.
 *   h.div.class('steps').children(StepList(h, { steps, open, onToggle: (key) => ToggledStep({ key }), onToast: ... }))
 */
export const StepList = <Msg>(
	h: Html.H<Msg>,
	input: StepsContext<Msg> & { readonly steps: readonly Step[] },
): Kids<Msg> => groupSteps(input.steps).flatMap((group) => stepGroupRow(h, input, group))

const stepGroupRow = <Msg>(h: Html.H<Msg>, context: StepsContext<Msg>, group: StepGroup): Kids<Msg> => {
	if (group.kind === 'single') {
		return stepRow(h, context, group.step)
	}
	const key = exploreKey(group)
	const open = context.open.has(key)
	const reads = group.steps.filter((step) => normalizeToolName(step.name) === 'read').length
	const searches = group.steps.length - reads
	const facts = [reads ? `Read ${reads}` : null, searches ? `Searched ${searches}` : null].filter(Boolean).join(', ')
	return [
		h.button
			.attrs({ type: 'button', 'aria-expanded': String(open) })
			.class('step grp clickable')
			.on('click', context.onToggle(key))
			.children(
				open
					? Icon(h, 'ChevronDown', ChevronDown, { class: 'i sm' })
					: Icon(h, 'ChevronRight', ChevronRight, { class: 'i sm' }),
				h.span.children(`Explored ${plural(group.steps.length, 'item')}`),
				h.span.class('muted').children(`· ${facts}`),
			),
		open ? h.div.class('substeps').children(group.steps.flatMap((step) => stepRow(h, context, step))) : null,
	]
}

const stepRow = <Msg>(h: Html.H<Msg>, context: StepsContext<Msg>, step: Step): Kids<Msg> => {
	const key = stepKey(step)
	const open = context.open.has(key)
	if (step.kind === 'thinking') {
		return [
			h.button
				.attrs({ type: 'button', 'aria-expanded': String(open) })
				.class('think clickable')
				.on('click', context.onToggle(key))
				.children(open ? step.text : firstLine(step.text)),
		]
	}
	if (step.kind === 'commentary') {
		return [proseOf(h, context, `commentary:${step.id}`, step.text)]
	}
	if (step.kind === 'skill') {
		return [
			h.button
				.attrs({ type: 'button', 'aria-expanded': String(open) })
				.class('step grp clickable')
				.on('click', context.onToggle(key))
				.children(
					StepGlyph(h, { icon: 'list' }),
					h.span
						.class('t')
						.children('Loaded skill ', step.name ? h.span.class('mono').children(step.name) : null),
				),
			open ? skillCard(h, context, `skill:${step.id}`, step.text) : null,
		]
	}
	const summary = summarizeStep(step)
	const name = normalizeToolName(step.name)
	const running = step.endedAt === null && step.approvalStatus !== 'pending'
	const denied = step.approvalStatus === 'denied'
	const feedback = denied ? readDenial(step.result)?.feedback : null
	if (name === 'todowrite') {
		return []
	}
	const isAgent = name === 'task' || name === 'agent'
	return [
		h.button
			.attrs({ type: 'button', 'aria-expanded': String(open) })
			.class('step grp clickable')
			.on('click', context.onToggle(key))
			.children(
				running ? h.span.class('spin') : StepGlyph(h, { icon: summary.icon }),
				h.span
					.class('t')
					.children(
						isAgent ? h.b.children(summary.verb) : summary.verb,
						' ',
						summary.target ? h.span.class('mono').children(summary.target) : null,
					),
				summary.meta && isEditTool(step.name) ? editMeta(h, summary.meta) : null,
				summary.meta && !isEditTool(step.name) ? h.span.class('muted').children(`· ${summary.meta}`) : null,
				step.approvalStatus === 'pending' ? h.span.class('muted').children('· Waiting for you') : null,
				denied ? h.span.class('del').children('· Denied') : null,
				step.isError && !denied ? h.span.class('del').children('· Failed') : null,
				step.endedAt && !isAgent && !denied
					? h.span.class('muted').children(`· ${formatDuration(step.endedAt - step.startedAt)}`)
					: null,
			),
		feedback ? h.div.class('denial').children(feedback) : null,
		open ? stepDetail(h, context, step) : null,
	]
}

const editMeta = <Msg>(h: Html.H<Msg>, meta: string) => {
	const [added, removed] = meta.split(' ')
	return h.span
		.class('counts')
		.children(h.span.class('add').children(added), ' ', h.span.class('del').children(removed))
}

const stepDetail = <Msg>(h: Html.H<Msg>, context: StepsContext<Msg>, step: ToolStep) => {
	const name = normalizeToolName(step.name)
	if (name === 'bash') {
		return commandCard(h, step)
	}
	if (name === 'skill' && step.result && isSyntheticSkillPromptMessage(step.result)) {
		return skillCard(h, context, `skill-result:${step.id}`, step.result)
	}
	if (isEditTool(step.name)) {
		return DiffCard(h, { step })
	}
	if (name === 'task' || name === 'agent') {
		return h.div
			.class('subtree')
			.children(
				step.children.length === 0 ? h.div.class('muted').children('No steps yet') : null,
				StepList(h, { ...context, steps: step.children }),
				step.result ? proseOf(h, context, `result:${step.id}`, truncate(step.result, 4000)) : null,
			)
	}
	return h.div
		.class('cmd')
		.children(
			h.div.class('h').children('Input'),
			h.pre.children(JSON.stringify(step.input, null, 2)),
			step.result ? [h.div.class('h').children('Result'), h.pre.children(truncate(step.result, 6000))] : null,
		)
}

// The instructions a skill gave the agent, read as a document rather than a raw result. Claude Code's first line only names
// the skill's directory; the row already names the skill.
const skillCard = <Msg>(h: Html.H<Msg>, context: StepsContext<Msg>, key: string, value: string) =>
	h.div
		.class('skill-card')
		.children(proseOf(h, context, key, value.replace(/^Base directory for this skill:[^\n]*\n+/, '')))

const commandStatus = <Msg>(h: Html.H<Msg>, step: ToolStep) => {
	if (step.endedAt === null) {
		return [Icon(h, 'Square', Square, { class: 'i sm' }), ' Running']
	}
	if (step.isError) {
		return [Icon(h, 'X', X, { class: 'i sm' }), ' Failed']
	}
	return [Icon(h, 'Check', Check, { class: 'i sm' }), ' Success']
}

const commandCard = <Msg>(h: Html.H<Msg>, step: ToolStep) => {
	const command = text(step.input.command)
	const description = text(step.input.description)
	const output = step.result ? truncate(step.result, 8000) : step.endedAt ? 'No output' : ''
	return h.div
		.class('cmd')
		.children(
			h.div.class('h').children(`Shell${description ? ` · ${description}` : ''}`),
			h.pre.children(h.span.class('p').children('$ '), command, '\n', output),
			h.div.class(step.isError ? 'f err' : 'f').children(commandStatus(h, step)),
		)
}

/**
 * The lines an edit tool call changed, removed in one color and added in another.
 *   DiffCard(h, { step })
 */
export const DiffCard = <Msg>(h: Html.H<Msg>, input: { readonly step: ToolStep }) => {
	const { step } = input
	const stepInput = step.input
	const edits: Array<{ old: string; next: string }> =
		normalizeToolName(step.name) === 'multiedit' && Array.isArray(stepInput.edits)
			? // SAFETY: a multiedit call's `edits` is a list of `{ old_string, new_string }` objects.
				(stepInput.edits as Array<Record<string, unknown>>).map((edit) => ({
					old: text(edit.old_string),
					next: text(edit.new_string),
				}))
			: [{ old: text(stepInput.old_string), next: text(stepInput.new_string, stepInput.content) }]
	return h.div.class('diffcard').children(
		h.div.class('h').children(h.span.class('mono').children(text(stepInput.file_path, stepInput.path))),
		edits.map((edit, index) =>
			h.div.key(String(index)).children(
				edit.old
					? edit.old
							.split('\n')
							.map((line, lineIndex) =>
								h.div
									.key(`d${lineIndex}`)
									.class('dl d')
									.children(h.span.class('n'), h.span.class('c').children(line)),
							)
					: null,
				edit.next
					.split('\n')
					.map((line, lineIndex) =>
						h.div
							.key(`a${lineIndex}`)
							.class('dl a')
							.children(h.span.class('n'), h.span.class('c').children(line)),
					),
			),
		),
	)
}

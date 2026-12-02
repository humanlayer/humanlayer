import type { ResolvedTaskWorkflow } from '@humanlayer/schemas/effect/taskconfiguration'
import { storeStream } from '@humanlayer/ui/effect-ui/store'
import { Effect, Stream } from 'effect'

import { DEFAULT_RESOLVED_TASK_WORKFLOW, TASK_SIZE_WORKFLOW_OPTIONS } from '@/modules/launcher-v3/launcher-v3-workflow'

export type TaskSize = 'small' | 'medium' | 'large' | 'unknown'

type TaskSizeOption = { value: TaskSize; label: string; description: string; workflow: ResolvedTaskWorkflow }

const sharedDescription = (value: 'small' | 'medium' | 'large') =>
	TASK_SIZE_WORKFLOW_OPTIONS.find((option) => option.value === value)?.description ?? ''

const UNKNOWN_SIZE: TaskSizeOption = {
	value: 'unknown',
	label: "Don't know yet",
	description: 'Explore a question, issue, or feature request',
	workflow: { workflowType: 'freeform', autoAdvance: false },
}

/**
 * How big the new task is, and the workflow each size launches. Small work and work you can't size
 * yet start freeform from the prompt; small work also aims at a pull request. Medium runs RPI and
 * large runs PRD / TDD, with the standard launcher's auto-advance defaults.
 */
export const TASK_SIZES: readonly TaskSizeOption[] = [
	{
		value: 'small',
		label: 'Small',
		description: sharedDescription('small'),
		workflow: { workflowType: 'freeform', autoAdvance: true },
	},
	{
		value: 'medium',
		label: 'Medium',
		description: `${sharedDescription('medium')} (RPI)`,
		workflow: DEFAULT_RESOLVED_TASK_WORKFLOW,
	},
	{
		value: 'large',
		label: 'Large',
		description: `${sharedDescription('large')} (PRD-TDD)`,
		workflow: { workflowType: 'prd_tdd', autoAdvance: true },
	},
	UNKNOWN_SIZE,
]

export function taskSizeOption(size: TaskSize): TaskSizeOption {
	return TASK_SIZES.find((option) => option.value === size) ?? UNKNOWN_SIZE
}

/** The workflow a new task of this size launches with. */
export function taskSizeWorkflow(size: TaskSize, smallAutoAdvance: boolean): ResolvedTaskWorkflow {
	const { workflow } = taskSizeOption(size)
	return size === 'small' ? { workflowType: workflow.workflowType, autoAdvance: smallAutoAdvance } : workflow
}

const SIZE_KEY = 'hl-min-task-size'
const AUTO_ADVANCE_KEY = 'hl-min-small-auto-advance'

const readRaw = (key: string): string | null => {
	try {
		return localStorage.getItem(key)
	} catch {
		return null
	}
}

// `useLocalStorage(key, initial)`: the stored JSON value, or `initial`; `initial` is written when nothing is stored,
// and a write is announced as a `storage` event so every reader of the key follows.
const localStorageStream = <A>(key: string, initial: A): Stream.Stream<A> =>
	Stream.suspend(() => {
		if (readRaw(key) === null) {
			writeLocalStorage(key, initial)
		}
		return storeStream({
			subscribe: (changed) => {
				window.addEventListener('storage', changed)
				return () => window.removeEventListener('storage', changed)
			},
			read: () => readRaw(key),
		}).pipe(
			Stream.map((raw) => {
				if (raw === null) {
					return initial
				}
				try {
					// SAFETY: the key only ever holds what writeLocalStorage wrote for this type.
					return JSON.parse(raw) as A
				} catch {
					return initial
				}
			}),
		)
	})

const writeLocalStorage = <A>(key: string, value: A) => {
	try {
		const raw = JSON.stringify(value)
		window.localStorage.setItem(key, raw)
		window.dispatchEvent(new StorageEvent('storage', { key, newValue: raw }))
	} catch {
		// Storage is blocked; there is nothing to persist.
	}
}

// `useTaskSize()` as a Stream of the size new tasks start with.
//   Subscription.make('task-size', taskSizeStream().pipe(Stream.map(ChangedTaskSize)))
export const taskSizeStream = (): Stream.Stream<TaskSize> => localStorageStream<TaskSize>(SIZE_KEY, 'unknown')

// The setter `useTaskSize()` returned, for a Command body.
export const setTaskSize = (size: TaskSize): Effect.Effect<void> => Effect.sync(() => writeLocalStorage(SIZE_KEY, size))

// `useSmallTaskAutoAdvance()` as a Stream.
export const smallTaskAutoAdvanceStream = (): Stream.Stream<boolean> =>
	localStorageStream<boolean>(AUTO_ADVANCE_KEY, true)

// The setter `useSmallTaskAutoAdvance()` returned, for a Command body.
export const setSmallTaskAutoAdvance = (autoAdvance: boolean): Effect.Effect<void> =>
	Effect.sync(() => writeLocalStorage(AUTO_ADVANCE_KEY, autoAdvance))

const storedNow = <A>(key: string, initial: A): A => {
	const raw = readRaw(key)
	if (raw === null) {
		return initial
	}
	try {
		// SAFETY: the key only ever holds what writeLocalStorage wrote for this type.
		return JSON.parse(raw) as A
	} catch {
		return initial
	}
}

// The value `useTaskSize()` returned on its first render, for a Model's `init`.
export const taskSizeNow = (): TaskSize => storedNow<TaskSize>(SIZE_KEY, 'unknown')

// The value `useSmallTaskAutoAdvance()` returned on its first render, for a Model's `init`.
export const smallTaskAutoAdvanceNow = (): boolean => storedNow<boolean>(AUTO_ADVANCE_KEY, true)

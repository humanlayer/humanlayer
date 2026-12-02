import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'
import { createStore } from 'zustand/vanilla'

/** `warning`: a push happened and GitHub is not connected; `accent`: the push's pull request exists. */
export type GitHubPanelAttention = 'warning' | 'accent'

interface GitHubPanelState {
	/** Failing-check count per reachable section, keyed per panel scope, repository and branch. */
	sections: Record<string, number>
	/** The dot on the GitHub tab per panel scope, until the reader opens the tab. */
	attention: Record<string, GitHubPanelAttention | null>
	report: (key: string, failingCheckCount: number) => void
	forget: (key: string) => void
	setAttention: (scopeKey: string, attention: GitHubPanelAttention | null) => void
	clearAttention: (scopeKey: string) => void
}

export const useGitHubPanelStore = createStore<GitHubPanelState>()((set) => ({
	sections: {},
	attention: {},
	report: (key, failingCheckCount) =>
		set((state) =>
			state.sections[key] === failingCheckCount
				? state
				: { sections: { ...state.sections, [key]: failingCheckCount } },
		),
	forget: (key) =>
		set((state) => {
			if (!(key in state.sections)) return state
			const { [key]: _forgotten, ...sections } = state.sections
			return { sections }
		}),
	setAttention: (scopeKey, attention) =>
		set((state) =>
			state.attention[scopeKey] === attention
				? state
				: { attention: { ...state.attention, [scopeKey]: attention } },
		),
	clearAttention: (scopeKey) =>
		set((state) => {
			if (!(scopeKey in state.attention)) return state
			const { [scopeKey]: _cleared, ...attention } = state.attention
			return { attention }
		}),
}))

const KEY_SEPARATOR = ':'

export const githubPanelSectionKey = (scopeKey: string, branchKey: string): string =>
	`${scopeKey}${KEY_SEPARATOR}${branchKey}`

/** The badge for a panel's tab: the failing checks across every section reporting under its scope. */
export const countGitHubPanelFailingChecks = (sections: Record<string, number>, scopeKey: string): number => {
	const prefix = `${scopeKey}${KEY_SEPARATOR}`
	let failingCheckCount = 0
	for (const [key, count] of Object.entries(sections)) {
		if (key.startsWith(prefix)) failingCheckCount += count
	}
	return failingCheckCount
}

// `useGitHubPanelFailingChecks(scopeKey)`: the failing-check count under a panel scope. Pipe into a Subscription keyed on `scopeKey`.
export const gitHubPanelFailingChecksStream = (scopeKey: string): Stream.Stream<number> =>
	zustandStream(useGitHubPanelStore, (state) => countGitHubPanelFailingChecks(state.sections, scopeKey))

// `useGitHubPanelAttention(scopeKey)`.
export const gitHubPanelAttentionStream = (scopeKey: string): Stream.Stream<GitHubPanelAttention | null> =>
	zustandStream(useGitHubPanelStore, (state) => state.attention[scopeKey] ?? null)

// `useReportGitHubPanelSection(key, { available, failingCheckCount })`: declare this Subscription (keyed on all three arguments) while the section renders; it forgets the section when it stops.
export const reportGitHubPanelSectionStream = (
	key: string,
	available: boolean,
	failingCheckCount: number,
): Stream.Stream<never> =>
	heldStream({
		hold: () => {
			const store = useGitHubPanelStore.getState()
			if (available) {
				store.report(key, failingCheckCount)
			} else {
				store.forget(key)
			}
			return () => useGitHubPanelStore.getState().forget(key)
		},
	})

// `useReportGitHubPanelAttention(scopeKey, attention)`: declare only while `attention` is not null, keyed on both arguments.
export const reportGitHubPanelAttentionStream = (
	scopeKey: string,
	attention: GitHubPanelAttention,
): Stream.Stream<never> =>
	heldStream({
		hold: () => {
			useGitHubPanelStore.getState().setAttention(scopeKey, attention)
			return () => useGitHubPanelStore.getState().clearAttention(scopeKey)
		},
	})

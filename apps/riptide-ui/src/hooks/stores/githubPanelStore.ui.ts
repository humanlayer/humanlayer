import { heldStream, zustandStream } from '@humanlayer/ui/effect-ui/store'
import { Stream } from 'effect'

import { countGitHubPanelFailingChecks, type GitHubPanelAttention, useGitHubPanelStore } from './githubPanelStore'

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

import { Component } from '@effect/ui'
import { Story } from '@effect/ui/testing'
import { it } from '@effect/vitest'
import { Effect } from 'effect'
import { expect } from 'vitest'

import {
	ConnectChipIntegration,
	DismissSuggestionChip,
	EnsureRememberedRepositoryKey,
	LauncherSuggestionChipsWired,
	LauncherSuggestionChipsWiredMessage,
} from './LauncherSuggestionChipsWired.ui'

const start = () =>
	Effect.gen(function* () {
		const s = yield* Story.make(LauncherSuggestionChipsWired, {})
		// What `useLocalStorage` did on mount.
		return s.resolve(EnsureRememberedRepositoryKey, Component.noop)
	})

it.effect('a click on a connect chip starts that integration', () =>
	Effect.gen(function* () {
		const s = yield* start()
		s.send(LauncherSuggestionChipsWiredMessage.ClickedSuggestionChip({ chipId: 'connect-jira' })).expectExact(
			ConnectChipIntegration,
		)
		expect(s.pending[0]?.command.args).toEqual({ integration: 'jira' })
		s.resolve(ConnectChipIntegration, Component.noop)
	}),
)

it.effect('a click on a chip it does not know does nothing', () =>
	Effect.gen(function* () {
		const s = yield* start()
		s.send(LauncherSuggestionChipsWiredMessage.ClickedSuggestionChip({ chipId: 'connect-slack' }))
		expect(s.pending).toHaveLength(0)
	}),
)

it.effect('dismissing a chip writes the suggestions store', () =>
	Effect.gen(function* () {
		const s = yield* start()
		s.send(
			LauncherSuggestionChipsWiredMessage.ClickedDismissSuggestionChip({ chipId: 'connect-github' }),
		).expectExact(DismissSuggestionChip)
		expect(s.pending[0]?.command.args).toEqual({ chipId: 'connect-github' })
		s.resolve(DismissSuggestionChip, Component.noop)
	}),
)

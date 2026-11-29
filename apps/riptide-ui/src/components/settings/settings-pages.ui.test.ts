import { Component } from '@effect/ui'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import {
	DiagnosticsSettingsSection,
	DiagnosticsSettingsSectionMessage,
	RunDiagnostics,
	UpdateClaude,
} from './DiagnosticsSettingsSection.ui'
import {
	ExperimentsSettingsSection,
	ExperimentsSettingsSectionMessage,
	UpdateUserSettings,
} from './ExperimentsSettingsSection.ui'

it('experiments: a toggle marks the request pending until its own answer arrives', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(ExperimentsSettingsSection, {})
			s.send(ExperimentsSettingsSectionMessage.ToggledSetting({ flag: 'diffViewerEnabled', checked: true }))
				.expectExact(UpdateUserSettings)
				.keepPending(UpdateUserSettings)
			expect(s.model.pending).toBe(true)
			s.send(ExperimentsSettingsSectionMessage.SucceededUpdateUserSettings({ id: 0 }))
			expect(s.model.pending).toBe(true)
			s.resolve(UpdateUserSettings, ExperimentsSettingsSectionMessage.SucceededUpdateUserSettings({ id: 1 }))
			expect(s.model.pending).toBe(false)
		}).pipe(Effect.scoped),
	))

it('experiments: Projects V2 only turns on', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(ExperimentsSettingsSection, {})
			s.send(ExperimentsSettingsSectionMessage.ToggledSetting({ flag: 'projectsV2Enabled', checked: false }))
			expect(s.pending).toHaveLength(0)
			expect(s.model.pending).toBe(false)
		}).pipe(Effect.scoped),
	))

it('diagnostics: running diagnostics re-enables the update button, an update locks it until then', () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const s = yield* Story.make(DiagnosticsSettingsSection, {})
			s.send(DiagnosticsSettingsSectionMessage.ClickedUpdateClaude())
				.expectExact(UpdateClaude)
				.keepPending(UpdateClaude)
			expect(s.model.updateStatus).toBe('pending')
			s.resolve(UpdateClaude, DiagnosticsSettingsSectionMessage.SucceededUpdateClaude())
			expect(s.model.updateStatus).toBe('succeeded')
			s.send(DiagnosticsSettingsSectionMessage.ClickedRunDiagnostics())
				.expectExact(RunDiagnostics)
				.keepPending(RunDiagnostics)
			expect(s.model.updateStatus).toBe('idle')
			s.resolve(RunDiagnostics, Component.noop)
		}).pipe(Effect.scoped),
	))

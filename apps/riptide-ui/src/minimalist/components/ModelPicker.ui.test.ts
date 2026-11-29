import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator } from '@effect/ui/testing'
import type { HostModelCatalog } from '@humanlayer/schemas/zod/model-catalog'
import { Effect, type Scope } from 'effect'
import { expect, it } from 'vitest'

import { CODEX_SIGN_IN, type ComposerSettings, modelCatalog } from '@/minimalist/lib/models'

import {
	CopySignIn,
	ModelPicker,
	ModelPickerEvents,
	ModelPickerMessage,
	PermissionPicker,
	PermissionPickerEvents,
} from './ModelPicker.ui'

const claude: ComposerSettings = {
	agent: 'claude',
	model: 'opus',
	effort: 'high',
	fastMode: false,
	permissionsMode: 'auto',
}

function report(codex: HostModelCatalog['codex']): HostModelCatalog {
	return { probedAt: 1, anthropic: { status: 'ok', models: [] }, codex }
}

// The scene draws the menu's rows whether it is open or not, so the pill is picked out by its class.
const pill = Locator.attr('class', 'pill')

const button = (name: string | RegExp) => HtmlLocator.role('button', { name })

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

const catalogs = [
	{ name: 'missing', supported_models: null },
	{ name: 'failed', supported_models: report({ status: 'unavailable', reason: 'transport', models: [] }) },
	{ name: 'empty', supported_models: report({ status: 'ok', models: [] }) },
]

for (const { name, supported_models } of catalogs) {
	it(`offers bundled Codex without sign-in claims for a ${name} catalog`, () =>
		run(
			Effect.gen(function* () {
				const s = yield* HtmlScene.make(ModelPicker, {
					settings: claude,
					catalog: modelCatalog({ supported_models }),
				})
				s.click(pill).click(button('More Codex models'))
				s.expect(button(/Set up Codex/)).toBeAbsent()
				s.expect(button('GPT-5.4')).toBeDisabled(false)
				s.click(button('GPT-5.4')).emitted(
					ModelPickerEvents.RequestedSettings({
						settings: {
							agent: 'codelayer',
							model: 'gpt-5.4',
							effort: 'high',
							fastMode: false,
							permissionsMode: 'bypass',
						},
					}),
				)
			}),
		))
}

const signedOut = modelCatalog({
	supported_models: report({ status: 'unavailable', reason: 'not_logged_in', models: [] }),
})

it('shows sign-in help alongside bundled models for a known auth failure', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(ModelPicker, {
				settings: claude,
				catalog: signedOut,
				usage: { hostName: 'Shared host', limits: null },
			})
			s.click(pill).click(button('More Codex models'))
			s.expect(button('GPT-5.4')).toBeDisabled(false)
			s.click(button(/Set up Codex/))
				.resolve(CopySignIn, ModelPickerMessage.SucceededCopySignIn())
				.emitted(
					ModelPickerEvents.RequestedToast({ text: 'Copied. Run it on Shared host to sign in to Codex.' }),
				)
		}),
	))

it('tells where to copy the sign-in command by hand when copying fails', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(ModelPicker, { settings: claude, catalog: signedOut })
			s.click(pill)
				.click(button(/Set up Codex/))
				.resolve(CopySignIn, ModelPickerMessage.FailedCopySignIn())
				.emitted(
					ModelPickerEvents.RequestedToast({ text: `Could not copy. Run ${CODEX_SIGN_IN} on the host.` }),
				)
		}),
	))

it('hands off to bundled Codex without changing a Claude session in place', () =>
	run(
		Effect.gen(function* () {
			const catalog = modelCatalog(null)
			const model = catalog.models.find((option) => option.value === 'gpt-5.4')
			if (!model) {
				throw new Error('The bundled catalog has no GPT-5.4')
			}
			const s = yield* HtmlScene.make(ModelPicker, { settings: claude, catalog, handoff: true })
			s.click(pill).click(button('More Codex models'))
			s.expect(Locator.text('Hand off to Codex')).toExist()
			s.click(button('GPT-5.4')).emitted(ModelPickerEvents.RequestedHandoff({ model }))
		}),
	))

it('keeps blocked handoff models disabled even with a fallback catalog', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(ModelPicker, {
				settings: claude,
				catalog: modelCatalog(null),
				handoff: true,
				handoffBlocked: 'Connect the host to hand off.',
			})
			s.click(pill).click(button('More Codex models'))
			s.expect(button('GPT-5.4')).toBeDisabled(true)
			s.expect(Locator.text('Connect the host to hand off.')).toExist()
		}),
	))

it('keeps effort and fast mode controls for a selected bundled Codex model', () =>
	run(
		Effect.gen(function* () {
			const settings: ComposerSettings = {
				...claude,
				agent: 'codelayer',
				model: 'gpt-5.4',
				effort: 'medium',
				permissionsMode: 'bypass',
			}
			const s = yield* HtmlScene.make(ModelPicker, {
				settings,
				catalog: modelCatalog({
					supported_models: report({ status: 'unavailable', reason: 'timeout', models: [] }),
				}),
			})
			s.click(pill)
			s.click(button('High')).emitted(
				ModelPickerEvents.RequestedSettings({ settings: { ...settings, effort: 'high' } }),
			)
			s.click(button(/Fast mode/)).emitted(
				ModelPickerEvents.RequestedSettings({ settings: { ...settings, fastMode: true } }),
			)
		}),
	))

it('folds older models behind a More item per agent', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(ModelPicker, { settings: claude, catalog: modelCatalog(null) })
			s.click(pill)
			s.expect(button('Opus 5.5')).toExist()
			s.expect(button('Opus 4.8')).toBeAbsent()
			s.expect(button('GPT-5.4')).toBeAbsent()
			s.click(button('More Claude Code models'))
			s.expect(button('Opus 4.8')).toExist()
			s.expect(button('More Claude Code models')).toBeAbsent()
			s.expect(button('GPT-5.4')).toBeAbsent()
		}),
	))

it('picks a permission mode and closes the menu', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(PermissionPicker, { settings: claude, autoMode: true })
			s.click(pill)
				.click(button(/^Ask first/))
				.emitted(
					PermissionPickerEvents.RequestedSettings({ settings: { ...claude, permissionsMode: 'default' } }),
				)
		}),
	))

it('disables Auto when the model does not offer it', () =>
	run(
		Effect.gen(function* () {
			const s = yield* HtmlScene.make(PermissionPicker, { settings: claude, autoMode: false })
			s.click(pill)
			s.expect(button(/Not available with this model/)).toBeDisabled(true)
		}),
	))

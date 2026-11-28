import { HtmlServer } from '@effect/ui/html'
import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { OmniSpinner } from './omni-spinner.ui'

it('draws the spinner and a capitalised verb', () =>
  Effect.runPromise(
    HtmlServer.renderToHtml(OmniSpinner, { verbs: ['thinking'] }).pipe(
      Effect.map(({ html }) => {
        expect(html).toContain('data-slot="omni-spinner"')
        expect(html).toContain('>Thinking<')
      }),
    ),
  ))

it('shows the label in place of the verb, and no verb without showVerb', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const labelled = yield* HtmlServer.renderToHtml(OmniSpinner, { label: 'Compacting…' })
      expect(labelled.html).toContain('>Compacting…<')
      const bare = yield* HtmlServer.renderToHtml(OmniSpinner, { showVerb: false })
      expect(bare.html).not.toContain('animate-fade-pulse')
    }),
  ))

it('rotates the verb only while one is shown, and animates the semi-circle only while it is the spinner', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* Story.make(OmniSpinner, { verbs: ['a', 'b'] })
      const keys = (): ReadonlyArray<string> => s.subscriptions.map((key) => key.split(':')[0] ?? '')
      expect(keys()).toContain('rotate-verb')
      expect(keys()).toContain('cycle-spinner')
      expect(keys().includes('change-semi-circle')).toBe(s.model.spinnerOrder[0] === 0)
      const labelled = yield* Story.make(OmniSpinner, { label: 'x' })
      expect(labelled.subscriptions.map((key) => key.split(':')[0])).not.toContain('rotate-verb')
    }).pipe(Effect.scoped),
  ))

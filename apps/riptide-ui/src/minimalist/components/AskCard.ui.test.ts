import { HtmlLocator, HtmlScene } from '@effect/ui/html/testing'
import { Locator, Story } from '@effect/ui/testing'
import { Effect, type Scope } from 'effect'
import { it } from 'vitest'

import { AskCard, AskCardEvents, AskCardMessage, CardKeys, type PendingApproval, ResolveApproval } from './AskCard.ui'

const run = (body: Effect.Effect<void, unknown, Scope.Scope>) => Effect.runPromise(body.pipe(Effect.scoped))

const approval = (command: string): PendingApproval => ({
	id: 'approval',
	tool_name: 'Bash',
	tool_input: { command },
	tool_use_id: 'tool',
	suggestions: null,
})

const open = (command: string) =>
	Effect.gen(function* () {
		const s = yield* HtmlScene.make(AskCard, { approval: approval(command), total: 1 })
		return s.expectMount(CardKeys({ keys: 'approval', busy: false, optionCount: 0, canContinue: false }))
	})

const collapsed = Locator.attr('class', 'collapsed')

it('shows a short command whole, with no toggle', () =>
	run(
		Effect.gen(function* () {
			const s = yield* open('bun test')
			s.expect(Locator.text('bun test')).toExist()
			s.expect(collapsed).toBeAbsent()
			s.expect(HtmlLocator.role('button', { name: /full command/ })).toBeAbsent()
		}),
	))

// A command taller than the window pushed Approve off screen with no way to scroll to it.
it('collapses a long command and keeps Approve reachable', () =>
	run(
		Effect.gen(function* () {
			const command = Array.from({ length: 40 }, (_, line) => `echo line ${line}`).join('\n')
			const s = yield* open(command)
			s.expect(collapsed).toExist()
			s.click(HtmlLocator.role('button', { name: 'Show the full command' }))
			s.expect(collapsed).toBeAbsent()
			s.expect(HtmlLocator.role('button', { name: 'Show less of the command' })).toHaveAttribute(
				'aria-expanded',
				'true',
			)
			s.expect(HtmlLocator.role('button', { name: /Approve/ })).toBeDisabled(false)
		}),
	))

it('collapses one very long wrapped line too', () =>
	run(
		Effect.gen(function* () {
			const s = yield* open(`curl ${'x'.repeat(2000)}`)
			s.expect(collapsed).toExist()
		}),
	))

it('sends the answers back as the tool feedback, and stays busy once it did', () =>
	run(
		Effect.gen(function* () {
			const question = {
				question: 'Which one?',
				options: [{ label: 'A' }, { label: 'B' }],
				multiSelect: false,
			}
			const s = yield* Story.make(AskCard, {
				approval: {
					id: 'approval',
					tool_name: 'AskUserQuestion',
					tool_input: { questions: [question] },
					tool_use_id: 'tool',
					suggestions: null,
				},
				total: 1,
			})
			s.send(AskCardMessage.RequestedNext())
			s.send(AskCardMessage.ToggledOption({ index: 1 }))
			s.send(AskCardMessage.RequestedNext()).expectExact(ResolveApproval)
			s.resolve(ResolveApproval, AskCardMessage.SucceededResolveApproval())
			s.send(AskCardMessage.RequestedApprove())
		}),
	))

it('asks for a toast when the answer did not go through', () =>
	run(
		Effect.gen(function* () {
			const s = yield* Story.make(AskCard, { approval: approval('bun test'), total: 1 })
			s.send(AskCardMessage.RequestedApprove()).expectExact(ResolveApproval)
			s.resolve(ResolveApproval, AskCardMessage.FailedResolveApproval()).emitted(
				AskCardEvents.RequestedToast({ text: 'Could not send your answer. The agent is still waiting.' }),
			)
			s.send(AskCardMessage.RequestedDeny()).emitted(
				AskCardEvents.RequestedDenyWithFeedback({ approvalId: 'approval', what: 'command' }),
			)
		}),
	))

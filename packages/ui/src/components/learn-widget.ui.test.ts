import type { LearnQuestion } from '@humanlayer/db/zodschemas/learn-questions'
import { Story } from '@effect/ui/testing'
import { assert, describe, it } from 'vitest'

import { LearnWidget, LearnWidgetMessage } from './learn-widget.ui'

const question = (correctIndex: number): LearnQuestion => ({
  question: 'Q',
  options: [{ label: 'a' }, { label: 'b' }],
  correctIndex,
  explanation: 'because',
})

const questions = [question(0), question(1), question(0)]

describe('LearnWidget', () => {
  it('starts a countdown on a right answer and advances when it runs out', () => {
    const s = Story.start(LearnWidget, { questions })
    s.send(LearnWidgetMessage.ClickedOption({ index: 0 }))
    assert.strictEqual(s.model.countdown, 3)
    assert.strictEqual(s.model.correct, 1)
    s.send(LearnWidgetMessage.TickedCountdown())
    s.send(LearnWidgetMessage.TickedCountdown())
    assert.strictEqual(s.model.countdown, 1)
    assert.strictEqual(s.model.currentIndex, 0)
    s.send(LearnWidgetMessage.TickedCountdown())
    assert.strictEqual(s.model.currentIndex, 1)
    assert.strictEqual(s.model.selectedAnswer, null)
    assert.strictEqual(s.model.countdown, null)
  })

  it('counts a wrong answer without a countdown, and ignores a second answer', () => {
    const s = Story.start(LearnWidget, { questions })
    s.send(LearnWidgetMessage.ClickedOption({ index: 1 }))
    s.send(LearnWidgetMessage.ClickedOption({ index: 0 }))
    assert.strictEqual(s.model.incorrect, 1)
    assert.strictEqual(s.model.correct, 0)
    assert.strictEqual(s.model.countdown, null)
  })

  it('fills the bar on the second frame and stops the countdown on go now', () => {
    const s = Story.start(LearnWidget, { questions })
    s.send(LearnWidgetMessage.ClickedOption({ index: 0 }))
    s.send(LearnWidgetMessage.FrameAfterAnswer())
    assert.isFalse(s.model.barFilling)
    s.send(LearnWidgetMessage.FrameAfterAnswer())
    assert.isTrue(s.model.barFilling)
    s.send(LearnWidgetMessage.ClickedGoNow())
    assert.strictEqual(s.model.currentIndex, 1)
    assert.strictEqual(s.model.countdown, null)
    assert.isFalse(s.model.barFilling)
  })

  it('does not start a countdown on the last question, and goes back', () => {
    const s = Story.start(LearnWidget, { questions })
    s.send(LearnWidgetMessage.ClickedNext())
    s.send(LearnWidgetMessage.ClickedNext())
    s.send(LearnWidgetMessage.ClickedOption({ index: 0 }))
    assert.strictEqual(s.model.countdown, null)
    s.send(LearnWidgetMessage.ClickedPrevious())
    assert.strictEqual(s.model.currentIndex, 1)
    assert.strictEqual(s.model.selectedAnswer, null)
  })
})

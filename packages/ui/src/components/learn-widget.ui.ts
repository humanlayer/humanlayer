import { Subscription, UiSchema } from '@effect/ui'
import { Html, HtmlSubscription } from '@effect/ui/html'
import type { LearnQuestion } from '@humanlayer/db/zodschemas/learn-questions'
import { Schema, Stream } from 'effect'
import { ChevronLeft, ChevronRight } from 'lucide'

import { Icon } from '../effect-ui/icon'
import { opaque } from '../effect-ui/opaque'
import { cn } from '../lib/utils'
import { Button } from './button.ui'
import { MarkdownRenderer } from './markdown-renderer.ui'

export const LearnWidgetProps = Schema.Struct({
  questions: opaque<LearnQuestion[]>(),
})

export const LearnWidgetMessage =UiSchema.TaggedEnum({
  ClickedPrevious: {},
  ClickedNext: {},
  ClickedGoNow: {},
  ClickedOption: { index: Schema.Number },
  TickedCountdown: {},
  FrameAfterAnswer: {},
})

const COUNTDOWN_SECONDS = 3

// The browser must paint the bar at 0% before it transitions to 100%: it fills on the second frame after the answer.
const FRAMES_BEFORE_FILL = 2

const LearnWidgetModel = Schema.Struct({
  currentIndex: Schema.Number,
  selectedAnswer: Schema.NullOr(Schema.Number),
  correct: Schema.Number,
  incorrect: Schema.Number,
  countdown: Schema.NullOr(Schema.Number),
  barFilling: Schema.Boolean,
  barFrames: Schema.Number,
})
type LearnWidgetModel = typeof LearnWidgetModel.Type

// Stops the countdown and the bar, then moves one question when there is one to go to.
const moveTo = (model: LearnWidgetModel, index: number, hasTarget: boolean): LearnWidgetModel => ({
  ...model,
  countdown: null,
  barFilling: false,
  barFrames: 0,
  ...(hasTarget ? { currentIndex: index, selectedAnswer: null } : {}),
})

// Draw it as `LearnWidget(h, { props: { questions } })`; it has no events.
export const LearnWidget = Html.component({
  name: 'LearnWidget',
  props: LearnWidgetProps,
  model: LearnWidgetModel,
  message: LearnWidgetMessage,
}).make({
  init: () => ({
    currentIndex: 0,
    selectedAnswer: null,
    correct: 0,
    incorrect: 0,
    countdown: null,
    barFilling: false,
    barFrames: 0,
  }),
  update: {
    ClickedPrevious: ($) => moveTo($.model, $.model.currentIndex - 1, $.model.currentIndex > 0),
    ClickedNext: ($) =>
      moveTo($.model, $.model.currentIndex + 1, $.model.currentIndex < $.props.questions.length - 1),
    ClickedGoNow: ($) =>
      moveTo($.model, $.model.currentIndex + 1, $.model.currentIndex < $.props.questions.length - 1),
    ClickedOption: ($, { index }) => {
      if ($.model.selectedAnswer !== null) {
        return $.model
      }
      const question = $.props.questions[$.model.currentIndex]
      const correct = index === question?.correctIndex
      const answered = $.evolve({
        selectedAnswer: index,
        correct: (count) => (correct ? count + 1 : count),
        incorrect: (count) => (correct ? count : count + 1),
      })
      // A right answer starts the auto-advance countdown unless this is the last question.
      return correct && $.model.currentIndex < $.props.questions.length - 1
        ? answered.evolve({ countdown: COUNTDOWN_SECONDS, barFilling: false, barFrames: 0 })
        : answered
    },
    TickedCountdown: ($) => {
      const countdown = $.model.countdown
      if (countdown === null) {
        return $.model
      }
      if (countdown - 1 > 0) {
        return $.evolve({ countdown: countdown - 1 })
      }
      return moveTo($.model, $.model.currentIndex + 1, $.model.currentIndex < $.props.questions.length - 1)
    },
    FrameAfterAnswer: ($) => {
      if ($.model.countdown === null || $.model.barFilling) {
        return $.model
      }
      return $.model.barFrames + 1 >= FRAMES_BEFORE_FILL
        ? $.evolve({ barFilling: true })
        : $.evolve({ barFrames: (frames) => frames + 1 })
    },
  },
  subscriptions: ({ model }) => [
    model.countdown !== null &&
      Subscription.make(
        'LearnWidget.countdown',
        // `Stream.tick` emits once at once: the first countdown step comes a second later.
        Stream.tick('1 second').pipe(
          Stream.drop(1),
          Stream.map(() => LearnWidgetMessage.TickedCountdown()),
        ),
      ),
    model.countdown !== null &&
      !model.barFilling &&
      HtmlSubscription.onAnimationFrame(() => LearnWidgetMessage.FrameAfterAnswer()),
  ],
  view: (h, model) => {
    const { questions } = h.props
    const question = questions[model.currentIndex]
    if (!question || questions.length === 0) {
      return h.div.class('text-muted-foreground text-sm font-mono p-2').children('No questions available')
    }
    const selectedAnswer = model.selectedAnswer
    const isAnswered = selectedAnswer !== null
    const isCorrect = selectedAnswer === question.correctIndex
    const hasNext = model.currentIndex < questions.length - 1
    const countdown = model.countdown

    return h.div.class('flex flex-col h-full').children(
      h.div.class('flex items-center justify-between mb-2 flex-shrink-0').children(
        h.span
          .class('text-sm font-mono')
          .children(
            h.span.class('text-[var(--terminal-fg-dim)]').children(`${model.currentIndex + 1}/${questions.length}`),
            h.span.class('text-[var(--terminal-fg-dim)]').children(' · '),
            h.span.class('text-[var(--terminal-success)]').children(String(model.correct)),
            h.span.class('text-[var(--terminal-fg-dim)]').children(' / '),
            h.span.class('text-[var(--terminal-error)]').children(String(model.incorrect)),
          ),
        h.div
          .class('flex items-center gap-1')
          .children(
            Button(h, { type: 'button', variant: 'ghost', size: 'icon', class: 'w-7 h-7' })
              .on('click', LearnWidgetMessage.ClickedPrevious())
              .disabled(model.currentIndex === 0)
              .children(Icon(h, 'ChevronLeft', ChevronLeft, { class: 'w-4 h-4' })),
            Button(h, { type: 'button', variant: 'ghost', size: 'icon', class: 'w-7 h-7' })
              .on('click', LearnWidgetMessage.ClickedNext())
              .disabled(!hasNext)
              .children(Icon(h, 'ChevronRight', ChevronRight, { class: 'w-4 h-4' })),
          ),
      ),
      h.div.class('flex-1 overflow-y-auto min-h-0 pr-1').children(
        question.context
          ? h.p.class('text-sm text-[var(--terminal-fg-dim)] font-mono mb-2').children(question.context)
          : null,
        h.p.class('text-sm font-mono mb-3').children(question.question),
        h.div.class('flex flex-col gap-1').children(
          question.options.map((option, i) => {
            const isCorrectOption = i === question.correctIndex
            const isSelected = i === selectedAnswer

            return h.div
              .key(`option-${i}`)
              .class('flex flex-col')
              .children(
                h.button
                  .attrs({ type: 'button' })
                  .on('click', LearnWidgetMessage.ClickedOption({ index: i }))
                  .disabled(isAnswered)
                  .class(
                    cn(
                      'w-full text-left px-2 py-1.5 text-sm font-mono transition-[background-color,border-color,transform] border-l-4 border-transparent',
                      !isAnswered &&
                        'bg-[color-mix(in_srgb,var(--terminal-fg-dim)_8%,transparent)] cursor-pointer hover:bg-[color-mix(in_srgb,var(--terminal-accent)_20%,transparent)] hover:border-l-[var(--terminal-accent)] active:scale-[0.99]',
                      isAnswered && 'cursor-default',
                      isAnswered &&
                        isCorrectOption &&
                        'bg-[color-mix(in_srgb,var(--terminal-success)_20%,transparent)] border-l-[var(--terminal-success)]',
                      isAnswered &&
                        isCorrectOption &&
                        isSelected &&
                        'animate-pulse-success text-[var(--terminal-success)]',
                      isAnswered &&
                        isSelected &&
                        !isCorrectOption &&
                        'bg-[color-mix(in_srgb,var(--terminal-error)_20%,transparent)] border-l-[var(--terminal-error)]',
                      isAnswered && !isCorrectOption && !isSelected && 'opacity-30',
                    ),
                  )
                  .children(
                    h.div.class('text-sm [&_pre]:text-sm [&_pre]:my-1 [&_p]:my-0.5').children(
                      MarkdownRenderer(h, {
                        key: `option-${i}`,
                        props: { content: option.label, variant: 'terminal' },
                        onEmit: { ClickedLine: () => undefined },
                      }),
                    ),
                  ),
                isAnswered && isSelected
                  ? h.div
                      .class(
                        cn(
                          'px-2 py-1.5 text-sm font-mono border-l-4',
                          isCorrect
                            ? 'bg-[color-mix(in_srgb,var(--terminal-success)_10%,transparent)] border-l-[var(--terminal-success)]'
                            : 'bg-[color-mix(in_srgb,var(--terminal-error)_10%,transparent)] border-l-[var(--terminal-error)]',
                        ),
                      )
                      .children(
                        h.span
                          .class(
                            cn(
                              'font-bold uppercase',
                              isCorrect ? 'text-[var(--terminal-success)]' : 'text-[var(--terminal-error)]',
                            ),
                          )
                          .children(isCorrect ? 'correct' : 'incorrect'),
                        h.span.class('text-[var(--terminal-fg-dim)]').children(` — ${question.explanation}`),
                      )
                  : null,
              )
          }),
        ),
      ),
      // Auto-advance countdown bar
      countdown !== null && countdown > 0
        ? h.div.class('flex-shrink-0 mt-2').children(
            h.div
              .class('flex items-center justify-between text-sm font-mono text-[var(--terminal-success)] mb-1')
              .children(
                h.span.children(`next in ${countdown}`),
                h.button
                  .attrs({ type: 'button' })
                  .on('click', LearnWidgetMessage.ClickedGoNow())
                  .class(
                    'uppercase tracking-wider hover:text-foreground hover:bg-[color-mix(in_srgb,var(--terminal-success)_15%,transparent)] cursor-pointer rounded px-2 py-0.5 transition-colors',
                  )
                  .children('go now'),
              ),
            h.div
              .class('h-0.5 w-full bg-[color-mix(in_srgb,var(--terminal-fg-dim)_15%,transparent)]')
              .children(
                h.div.class('h-full bg-[var(--terminal-success)] transition-[width] ease-linear').style({
                  width: model.barFilling ? '100%' : '0%',
                  transitionDuration: `${COUNTDOWN_SECONDS * 1000}ms`,
                }),
              ),
          )
        : null,
    )
  },
})

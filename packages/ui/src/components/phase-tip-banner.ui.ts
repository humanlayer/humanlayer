import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'
import { Button } from './button.ui'
import { MarkdownRenderer } from './markdown-renderer.ui'
import { SessionLabelBadge } from './session-label-badge.ui'

const RESEARCH_QUESTIONS_TIP =
  "The agent is preparing research questions. You can review them if you'd like, but the session will automatically proceed to research when they're ready."

// The markdown of each phase's tip, as the React tip components passed it; a phase missing here has no tip.
const PHASE_TIP_MARKDOWN = new Map<string, string>([
  [
    'research',
    `This phase produces an objective analysis of how the codebase works today. Compressing truth — no implementation intentions leaking in.

When the artifact is created, look for:

- Accuracy and completeness against actual code
- **Resolve open questions before moving on** — ask the agent to investigate, answer yourself, or remove
- **Ask the agent** to dig deeper into specific areas or remove irrelevant findings`,
  ],
  [
    'design',
    `**Most important phase.** Research meets ticket for the first time. The agent presents design questions with options and recommendations. Everything that matters goes in this doc — come back here if you ever need to rewind.

When the artifact is created, look for:

- Trade-offs covered, recommendations grounded in research, correct patterns surfaced
- Answer questions, provide preferences not listed, surface different patterns
- This doc drives the build — every detail and preference you have should be tracked
- **Ask the agent** to add detail for anything that you don't want to yolo or vibe code`,
  ],
  [
    'structure',
    `This phase produces a phased plan describing the order of changes. Design was about where we're going — structure is about how we get there.

When the artifact is created, look for:

- **Vertical slices over horizontal layers** — wire multiple systems together per phase, testable independently
- Each phase independently verifiable, validation steps match how you would test this feature along the way
- No conditional forks — every decision should already be made
- **Ask the agent** to reorder phases or add code snippets`,
  ],
  [
    'plan',
    `This phase produces a detailed implementation plan with specific file changes and code snippets. This is more for the implementing agent — spot check it, real code review happens during implementation.

When the artifact is created, look for:

- Validation commands are correct — wrong test commands waste agent context
- Correct file paths, no obvious code smells
- **Ask the agent** to add detail, fix commands, or adjust testing approach`,
  ],
  [
    'worktree-setup',
    `Research and planning happens on main for up-to-date code. This phase creates a git worktree to isolate your changes.

When setup completes, check:

- Correct branch name and working directory path
- **Ask the agent** for a different branch name or additional setup`,
  ],
  [
    'implementation',
    `The agent executes the plan phase by phase using a subagent, keeping parent context low for re-steering.

Between phases:

- Review the diff, run locally, check tests — say **"commit and proceed"** when happy
- To make changes between phases or at the end: iterate here, or use \`/rpi:iterate-implementation\` in a new session
- When done: use \`/rpi:describe-pr\` to create a PR with a detailed description`,
  ],
  [
    'describe-pr',
    `This phase produces a PR description summarizing changes, linking to the ticket, and providing a test plan. Deviations from the plan are captured here.

When the description is ready, check:

- Accurate summary, documented deviations, linked ticket, complete test plan
- **Ask the agent** to adjust the description, modify the test plan, or add caveats`,
  ],
])

/** True when the phase has written tip content — use this to decide whether to
 * surface a Tips affordance at all, so we never show an empty tab or modal. */
export const hasPhaseTip = (phase: string | null | undefined): boolean =>
  !!phase && (phase === 'research-questions' || PHASE_TIP_MARKDOWN.has(phase))

// `PhaseTipRoot(phase, children)` returns the children, or none when the phase has no tip: spread it into the caller's `.children(...)`.
export const PhaseTipRoot = <C>(phase: string, children: ReadonlyArray<C>): ReadonlyArray<C> =>
  hasPhaseTip(phase) ? children : []

// `PhaseTipContent(h, { phase })` is the tip's body, or `undefined` when the phase has none. The markdown is a child component keyed by the phase, so a new phase mounts a fresh one, as a new tip component did in React.
export const PhaseTipContent = <Msg>(h: Html.H<Msg>, input: { readonly phase: string }) => {
  if (input.phase === 'research-questions') {
    return h.p.children(RESEARCH_QUESTIONS_TIP)
  }
  const content = PHASE_TIP_MARKDOWN.get(input.phase)
  if (content === undefined) {
    return undefined
  }
  return MarkdownRenderer(h, {
    key: `phase-tip-${input.phase}`,
    props: { content },
    onEmit: { ClickedLine: () => undefined },
  })
}

// `PhaseTipBanner(h, { phase, onDontShowAgain?: msg, class? })` returns the root builder, or `undefined` when the phase has no tip (React drew null). The button shows only when `onDontShowAgain` is given.
export const PhaseTipBanner = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly phase: string
    readonly onDontShowAgain?: Msg | undefined
    readonly class?: string | undefined
  },
) => {
  const { phase, onDontShowAgain } = input
  if (!hasPhaseTip(phase)) {
    return undefined
  }
  return h.div.class(cn('flex flex-col gap-2 p-2 h-full min-h-0 text-xs', input.class)).children(
    h.div
      .class('shrink-0 mb-1')
      .children(SessionLabelBadge(h, { label: { name: `rpi:${phase}`, title: phase }, class: 'w-auto' })),
    h.div.class('flex-1 min-h-0 overflow-y-auto').children(PhaseTipContent(h, { phase })),
    onDontShowAgain !== undefined &&
      h.div
        .class('shrink-0')
        .children(
          Button(h, { variant: 'secondary', size: 'sm', class: 'self-start' })
            .on('click', onDontShowAgain)
            .children("Don't show again"),
        ),
  )
}

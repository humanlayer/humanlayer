import type { Html } from '@effect/ui/html'

import { cn } from '../../lib/utils'
import { Icon } from '../../effect-ui/icon'
import { Button } from '../button.ui'
import { GitBranch } from 'lucide'

export type GitHubPushCardState =
  | {
      kind: 'not_connected'
      branch: string
      repoFullName: string
    }
  | {
      kind: 'pull_request'
      branch: string
      number: number
      isDraft: boolean
      /** Null when the checks have not been counted; the body then names the capability only. */
      checkCount: number | null
    }

const Code = <Msg>(h: Html.H<Msg>, text: string) => h.code.class('font-mono text-accent').children(text)

const checksQueued = (checkCount: number | null): string =>
  checkCount === null || checkCount === 0 ? '' : `${checkCount} ${checkCount === 1 ? 'check' : 'checks'} queued. `

// The card under the tool call that pushed a branch, as one element for both moments (see the React file).
// `GitHubPushCard(h, { state, onConnect: ClickedConnect(), onLater: ClickedLater(), onOpenGitHubTab: ClickedOpenGitHubTab() })`.
export const GitHubPushCard = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly state: GitHubPushCardState
    readonly onConnect: NoInfer<Msg>
    readonly onLater: NoInfer<Msg>
    readonly onOpenGitHubTab: NoInfer<Msg>
  },
) => {
  const { state } = input
  const needsConnection = state.kind === 'not_connected'
  const headline =
    state.kind === 'not_connected'
      ? [
          h.span
            .class('min-w-0 truncate')
            .children(Code(h, state.branch), ' pushed to ', Code(h, state.repoFullName)),
        ]
      : [
          h.span
            .class('min-w-0 flex-1 truncate')
            .children(
              Code(h, state.branch),
              ' · ',
              Code(h, `#${state.number}`),
              ' ',
              state.isDraft ? 'opened as draft' : 'opened',
            ),
          Button(h, { size: 'xs', variant: 'outline', class: 'h-6 shrink-0 px-2 text-[11px]' })
            .on('click', input.onOpenGitHubTab)
            .children('Open GitHub tab'),
        ]
  return h.div.class('px-4 pb-4').children(
    h.div
      .class(
        cn(
          'flex max-w-[720px] flex-col gap-1.5 border border-border border-l-2 px-3 py-2',
          needsConnection
            ? 'border-l-[var(--terminal-warning)] bg-[var(--terminal-warning)]/5'
            : 'border-l-accent bg-accent/5',
        ),
      )
      .attrs({ 'data-testid': 'github-push-card', 'data-state': state.kind })
      .children(
        h.div
          .class('flex items-center gap-2 text-xs text-foreground')
          .children(
            Icon(h, 'GitBranch', GitBranch, {
              class: cn('size-3.5 shrink-0', needsConnection ? 'text-[var(--terminal-warning)]' : 'text-accent'),
            }),
            headline,
          ),
        h.p
          .class('text-xs text-muted-foreground')
          .children(
            state.kind === 'not_connected'
              ? 'Connect GitHub to create pull requests and manage them from HumanLayer.'
              : `${checksQueued(state.checkCount)}Failing checks can be sent to the agent from the GitHub tab.`,
          ),
        state.kind === 'not_connected' &&
          h.div
            .class('flex flex-wrap items-center gap-2 pt-0.5')
            .children(
              Button(h, { size: 'xs', variant: 'outline', class: 'h-6 px-2 text-[11px]' })
                .on('click', input.onConnect)
                .children('Connect GitHub'),
              Button(h, { size: 'xs', variant: 'ghost', class: 'h-6 px-2 text-[11px] text-muted-foreground' })
                .on('click', input.onLater)
                .children('Later'),
            ),
      ),
  )
}

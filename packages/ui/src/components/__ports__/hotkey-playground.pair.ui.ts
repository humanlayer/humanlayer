import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { opaque } from '../../effect-ui/opaque'
import { HotkeyPlaygroundFrame, PlaygroundControls } from '../hotkey-playground.ui'
import { type PlaygroundState, initialPlaygroundState } from '../hotkey-playground'

export const HotkeyPlaygroundCases = {
  Initial: initialPlaygroundState,
  NavExpanded: {
    ...initialPlaygroundState,
    area: 'PLAYGROUND_LEFT_NAV',
    navIndex: 3,
    expandedNavRow: 2,
    step: 7,
    lastAction: 'expand',
    actionSeq: 5,
  },
  RightPane: {
    ...initialPlaygroundState,
    area: 'PLAYGROUND_RIGHT_PANE',
    artifactLine: 4,
    step: 11,
    lastAction: 'focusRight',
    actionSeq: 3,
  },
  InputFocused: { ...initialPlaygroundState, mainIndex: 2, inputFocused: true, step: 3, lastAction: 'enter', actionSeq: 2 },
  SidebarHidden: { ...initialPlaygroundState, sidebarCollapsed: true, step: 14, lastAction: 'toggleSidebar', actionSeq: 4 },
  Restarted: { ...initialPlaygroundState, restartCount: 2, lastAction: null, actionSeq: 0 },
  Done: { ...initialPlaygroundState, step: 15, mainIndex: 5, lastAction: 'down', actionSeq: 9 },
} as const satisfies Record<string, PlaygroundState>

export const HotkeyPlaygroundPair = Html.component({
  name: 'HotkeyPlaygroundPair',
  props: Schema.Struct({ state: opaque<PlaygroundState>() }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    h.div
      .class('max-w-4xl space-y-2')
      .children(
        PlaygroundControls(h, { state: h.props.state }).key('controls'),
        HotkeyPlaygroundFrame(h, { state: h.props.state }).key('frame'),
      ),
})

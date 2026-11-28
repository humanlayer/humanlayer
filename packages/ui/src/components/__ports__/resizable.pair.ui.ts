import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ResizableGroupRoot, ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../resizable.ui'

const Content = <Msg>(h: Html.H<Msg>, label: string) =>
  h.div.class('flex h-full items-center justify-center p-6').children(h.span.class('font-semibold').children(label))

export const ResizablePairDemo = Html.component({
  name: 'ResizablePairDemo',
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div.class('flex flex-col gap-6 p-4').children(
      ResizablePanelGroup(h, {
        key: 'horizontal',
        props: {
          orientation: 'horizontal',
          panels: [
            { id: 'one', defaultSize: '30%', minSize: '20%' },
            { id: 'two', defaultSize: '45%' },
            { id: 'three', defaultSize: '25%', minSize: '10%', collapsible: true, collapsedSize: 0 },
          ],
        },
        onEmit: {
          ChangedLayout: () => undefined,
          SettledLayout: () => undefined,
          ResizedPanel: () => undefined,
          HandledCommand: () => undefined,
        },
        view: (group) =>
          ResizableGroupRoot(h, group, { class: 'h-40 w-[600px] rounded-lg border' }).children(
            ResizablePanel(h, group, { id: 'one' }).children(Content(h, 'One')),
            ResizableHandle(h, group, { after: 'one', withHandle: true }),
            ResizablePanel(h, group, { id: 'two' }).children(Content(h, 'Two')),
            ResizableHandle(h, group, { after: 'two' }),
            ResizablePanel(h, group, { id: 'three' }).children(Content(h, 'Three')),
          ),
      }),
      ResizablePanelGroup(h, {
        key: 'vertical',
        props: {
          orientation: 'vertical',
          panels: [{ id: 'top', defaultSize: '40%' }, { id: 'bottom' }],
        },
        onEmit: {
          ChangedLayout: () => undefined,
          SettledLayout: () => undefined,
          ResizedPanel: () => undefined,
          HandledCommand: () => undefined,
        },
        view: (group) =>
          ResizableGroupRoot(h, group, { class: 'h-64 w-[600px] rounded-lg border' }).children(
            ResizablePanel(h, group, { id: 'top' }).children(Content(h, 'Top')),
            ResizableHandle(h, group, { after: 'top', withHandle: true }),
            ResizablePanel(h, group, { id: 'bottom' }).children(Content(h, 'Bottom')),
          ),
      }),
    ),
})

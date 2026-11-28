import { Story } from '@effect/ui/testing'
import { expect, it } from 'vitest'

import { ResizableMessage, ResizablePanelGroup } from './resizable.ui'

const panels = [
  { id: 'one', defaultSize: '30%', minSize: '20%' },
  { id: 'two', defaultSize: '45%' },
  { id: 'three', defaultSize: '25%', minSize: '10%', collapsible: true, collapsedSize: 0 },
]

const constraint = (panelId: string, defaultSize: number, minSize = 0, collapsible = false) => ({
  panelId,
  collapsedSize: 0,
  collapsible,
  defaultSize,
  minSize,
  maxSize: 100,
})

// @ts-expect-error Story's types take a component with a view; a headless one runs the same update.
const start = () => Story.start(ResizablePanelGroup, { panels })

type Cursor = ReturnType<typeof start>

// The tags of the events since the last call, acknowledged so the next step may run.
const heard = (s: Cursor) => {
  const [first, ...rest] = s.current.emitted
  if (first === undefined) {
    return []
  }
  const events = [first, ...rest]
  s.emitted(first, ...rest)
  return events.map((event) => event._tag)
}

const measured = () => {
  const s = start().send(
    ResizableMessage.ChangedGroupSize({
      groupSize: 1000,
      constraints: [constraint('one', 30, 20), constraint('two', 45), constraint('three', 25, 10, true)],
    }),
  )
  return s
}

it('starts from the default sizes and reports the layout', () => {
  const s = measured()
  expect(s.model.layout).toEqual({ one: 30, two: 45, three: 25 })
  expect(heard(s)).toEqual(['ChangedLayout', 'SettledLayout'])
})

it('moves a separator by five percent per arrow key and stops at a minimum', () => {
  const s = measured()
  heard(s)
  s.send(ResizableMessage.PressedSeparatorKey({ after: 'one', key: 'ArrowRight' }))
  expect(s.model.layout).toEqual({ one: 35, two: 40, three: 25 })
  expect(heard(s)).toEqual(['ChangedLayout', 'SettledLayout'])
  s.send(ResizableMessage.PressedSeparatorKey({ after: 'one', key: 'Home' }))
  expect(s.model.layout).toEqual({ one: 20, two: 55, three: 25 })
})

it('drags from the layout at the press, and settles when the pointer is released', () => {
  const s = measured()
  heard(s)
  s.send(ResizableMessage.PressedSeparator({ after: 'two' })).send(ResizableMessage.MovedPointer({ delta: 10 }))
  expect(s.model.layout).toEqual({ one: 30, two: 55, three: 15 })
  expect(heard(s)).toEqual(['ChangedLayout'])
  s.send(ResizableMessage.MovedPointer({ delta: 4 }))
  expect(s.model.layout).toEqual({ one: 30, two: 49, three: 21 })
  expect(heard(s)).toEqual(['ChangedLayout'])
  s.send(ResizableMessage.ReleasedPointer())
  expect(s.model.dragging).toBeNull()
  expect(heard(s)).toEqual(['SettledLayout'])
})

it('collapses a collapsible panel and expands it to the size it had', () => {
  const s = measured()
  heard(s)
  s.send(
    ResizableMessage.RequestedPanelChange({ token: 't1', action: 'collapse', panel: 'three', percent: null, layout: null }),
  )
  expect(s.model.layout['three']).toBe(0)
  expect(heard(s)).toContain('HandledCommand')
  s.send(
    ResizableMessage.RequestedPanelChange({ token: 't2', action: 'expand', panel: 'three', percent: null, layout: null }),
  )
  expect(s.model.layout['three']).toBe(25)
})

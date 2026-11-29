import { Story } from '@effect/ui/testing'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { pinEdgeMarkers, ScatterChart, ScatterChartEvents } from './scatter-chart.ui'

const first = { x: 10, y: 4, label: 'a' }
const second = { x: 20, y: 9, label: 'b' }
const data = [first, second]
const props = { id: 'test', data, config: {} }

it('shows the tooltip for the hovered point and hides it when the pointer leaves', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* Story.make(ScatterChart, props)
      s.send({ _tag: 'EnteredPoint', series: 'points', index: 1 })
      expect(s.model.active).toEqual({ series: 'points', index: 1 })
      s.send({ _tag: 'LeftPoint' })
      expect(s.model.active).toBeNull()
    }).pipe(Effect.scoped),
  ))

it('dismisses the tooltip on Escape until the pointer moves to another point', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* Story.make(ScatterChart, props)
      s.send({ _tag: 'EnteredPoint', series: 'points', index: 0 })
      s.send({ _tag: 'PressedEscape' })
      expect(s.model.dismissed).toBe(true)
      s.send({ _tag: 'EnteredPoint', series: 'points', index: 1 })
      expect(s.model.dismissed).toBe(false)
    }).pipe(Effect.scoped),
  ))

it('listens for Escape only while a point is hovered', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* Story.make(ScatterChart, props)
      expect(s.subscriptions).toHaveLength(0)
      s.send({ _tag: 'EnteredPoint', series: 'points', index: 0 })
      expect(s.subscriptions).toHaveLength(1)
    }).pipe(Effect.scoped),
  ))

it('keeps the last tooltip box and ignores an empty one or a change under a pixel', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const s = yield* Story.make(ScatterChart, props)
      s.send({ _tag: 'ResizedTooltip', width: 120, height: 60 })
      s.send({ _tag: 'ResizedTooltip', width: 0, height: 0 })
      s.send({ _tag: 'ResizedTooltip', width: 120.5, height: 60.5 })
      expect([s.model.tooltipWidth, s.model.tooltipHeight]).toEqual([120, 60])
      s.send({ _tag: 'ResizedTooltip', width: 150, height: 60 })
      expect(s.model.tooltipWidth).toBe(150)
    }).pipe(Effect.scoped),
  ))

it('reports the clicked point, and the pinned marker for an edge-marker click', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const markers = [{ x: 15, y: 90, label: 'outlier' }]
      const s = yield* Story.make(ScatterChart, { ...props, yDomain: [0, 10], edgeMarkers: markers })
      s.send({ _tag: 'ClickedPoint', series: 'points', index: 1 })
      s.emitted(ScatterChartEvents.Picked({ point: second }))
      s.send({ _tag: 'ClickedPoint', series: 'markers', index: 0 })
      const pinned = pinEdgeMarkers([0, 10], markers)?.[0]
      expect(pinned).toMatchObject({ y: 10, trueY: 90, clampedTo: 'top' })
      s.emitted(ScatterChartEvents.Picked({ point: pinned ?? first }))
    }).pipe(Effect.scoped),
  ))

it('pins an edge marker at the edge its caller named, else the one its value crossed', () => {
  const pinned = pinEdgeMarkers(
    [0, 10],
    [
      { x: 1, y: 5, label: 'fence', edge: 'bottom' },
      { x: 2, y: 50, label: 'above' },
      { x: 3, y: -50, label: 'below' },
    ],
  )
  expect(pinned?.map((marker) => [marker.y, marker.clampedTo])).toEqual([
    [0, 'bottom'],
    [10, 'top'],
    [0, 'bottom'],
  ])
  expect(pinEdgeMarkers(undefined, [{ x: 1, y: 5, label: 'x' }])).toBeNull()
})

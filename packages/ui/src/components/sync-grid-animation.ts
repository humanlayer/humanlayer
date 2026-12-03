import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'
import {
  FILL_CYCLE,
  PATH_INDEX_BY_CELL,
  RING_CYCLE,
  RING_INDEX_BY_CELL,
  SIZE_WIDTHS,
  SNAKE_CYCLE,
  type SyncGridAnimationProps,
} from './sync-grid-animation.react'

// Driven by the CSS keyframes in globals.css: the view holds no state and starts no timer.
// Call: `SyncGridAnimation(h, { variant: 'ring', size: 'md', class: 'text-muted-foreground' })`; chain extra attributes on the result. `style` is merged after the grid's own, as React's `style` prop was.
export const SyncGridAnimation = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly variant?: SyncGridAnimationProps['variant']
    readonly speed?: number | undefined
    readonly size?: SyncGridAnimationProps['size']
    readonly class?: string | undefined
    readonly gridSize?: number | undefined
    readonly synchronized?: boolean | undefined
    readonly style?: Html.Style | undefined
  } = {},
) => {
  const variant = input.variant ?? 'fill'
  const size = input.size ?? 'sm'
  const gridSize = input.gridSize ?? 3
  const speed = input.speed ?? (variant === 'ring' ? 100 : 150)
  const cycleSteps = variant === 'fill' ? FILL_CYCLE : variant === 'ring' ? RING_CYCLE : SNAKE_CYCLE
  const cycleMs = cycleSteps * speed

  // A negative delay starts synchronized instances at the current wall-clock position in the cycle.
  const now = typeof performance !== 'undefined' ? performance.timeOrigin + performance.now() : 0
  const epoch = input.synchronized === true ? -(now % cycleMs) : 0

  const offset = Math.floor((gridSize - 3) / 2)
  const totalCells = gridSize * gridSize

  const cell = (i: number) => {
    const row = Math.floor(i / gridSize)
    const col = i % gridSize
    const innerRow = row - offset
    const innerCol = col - offset
    const isInner = innerRow >= 0 && innerRow < 3 && innerCol >= 0 && innerCol < 3

    if (!isInner) {
      return h.div.key(String(i)).class('bg-current opacity-[0.06]').style({ borderRadius: '0' })
    }

    const cellKey = innerRow * 3 + innerCol
    const pathIndex = variant === 'ring' ? RING_INDEX_BY_CELL[cellKey] : PATH_INDEX_BY_CELL[cellKey]

    // The ring never lights the center cell
    if (pathIndex === -1) {
      return h.div.key(String(i)).class('bg-current').style({ borderRadius: '0', opacity: '0.08' })
    }

    const animationName = animationNameOf(variant, pathIndex)
    // Fill keyframes carry the activation offset themselves; ring/snake cells phase-shift the shared block by path position.
    const delayMs = variant === 'fill' ? epoch : epoch + (pathIndex ?? 0) * speed - cycleMs

    return h.div.key(String(i)).class('bg-current').style({
      borderRadius: '0',
      opacity: '0.35',
      animationName,
      animationDuration: `${cycleMs}ms`,
      animationDelay: `${delayMs}ms`,
      animationIterationCount: 'infinite',
      animationTimingFunction: 'linear',
    })
  }

  return h.div
    .class(cn('inline-grid aspect-square text-accent', SIZE_WIDTHS[size], input.class))
    .style({
      gridTemplateColumns: `repeat(${gridSize}, 1fr)`,
      gridTemplateRows: `repeat(${gridSize}, 1fr)`,
      gap: '8%',
      ...input.style,
    })
    .attrs({ role: 'img', 'aria-label': 'Syncing' })
    .children(Array.from({ length: totalCells }, (_, i) => cell(i)))
}

function animationNameOf(variant: NonNullable<SyncGridAnimationProps['variant']>, pathIndex: number | undefined) {
  if (variant === 'fill') {
    return `sync-grid-fill-cell-${pathIndex}`
  }
  return variant === 'ring' ? 'sync-grid-ring-cell' : 'sync-grid-snake-cell'
}

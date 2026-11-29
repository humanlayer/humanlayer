import type { ScatterDataPoint, ScatterEdgeMarker } from '../charts/scatter-chart'

export const pairConfig = { points: { label: 'Sessions', color: 'var(--chart-1)' } }

const messages = [120, 340, 210, 480, 95, 410, 260, 530, 180, 390, 300, 450]
const sessions = [4, 11, 7, 15, 3, 13, 9, 17, 6, 12, 10, 14]
const users = [2, 5, 3, 8, 1, 6, 4, 9, 3, 6, 5, 7]

export const pairPoints: Array<ScatterDataPoint & { users: number }> = messages.map((x, index) => ({
  x,
  y: sessions[index] ?? 0,
  label: `Mar ${index + 1}`,
  users: users[index] ?? 0,
}))

export const pairLabeled = pairPoints.slice(-10).map((point) => ({ ...point, id: point.label }))

export const pairSigned: ScatterDataPoint[] = [
  { x: 10, y: -40, label: 'a' },
  { x: 25, y: 12, label: 'b' },
  { x: 40, y: 55, label: 'c' },
  { x: 55, y: -8, label: 'd' },
  { x: 70, y: 30, label: 'e' },
]

export const pairEdgeMarkers: ScatterEdgeMarker[] = [
  { x: 33, y: 140, label: 'high outlier', edge: 'top' },
  { x: 62, y: -120, label: 'low outlier', edge: 'bottom' },
]

// A median line through the points, as the story fits it.
export const pairTrend = { slope: 0.03, intercept: 1.5, label: 'median' }

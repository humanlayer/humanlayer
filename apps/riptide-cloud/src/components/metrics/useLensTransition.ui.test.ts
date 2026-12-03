import type { ScatterDataPoint } from '@humanlayer/ui/components/charts/scatter-chart.ui'
import { expect, it } from 'vitest'

import {
	advanceLensTransition,
	initLensTransition,
	lensTransitionSubscriptions,
	retargetLensTransition,
} from './useLensTransition.ui'

const point = (id: string, y: number): ScatterDataPoint => ({ id, x: 1, y, label: id }) as ScatterDataPoint

it('snaps when the animation key is unchanged or motion is reduced', () => {
	const state = initLensTransition([point('a', 1)], [0, 10], 'loc:1:2')
	const next = [point('a', 5)]
	const same = retargetLensTransition(state, { points: next, domain: [0, 10], key: 'loc:1:2', reduceMotion: false })
	expect(same.display).toBe(next)
	expect(same.tween).toBeNull()
	const reduced = retargetLensTransition(state, {
		points: next,
		domain: [0, 20],
		key: 'commits:1:2',
		reduceMotion: true,
	})
	expect(reduced.display).toBe(next)
	expect(reduced.tween).toBeNull()
})

it('slides each dot from its projected position when the key changes', () => {
	const state = initLensTransition([point('a', 5)], [0, 10], 'loc:1:2')
	const target = [point('a', 8)]
	const started = retargetLensTransition(state, {
		points: target,
		domain: [0, 100],
		key: 'commits:1:2',
		reduceMotion: false,
	})
	expect(started.tween?.from[0]?.y).toBe(50)
	expect(started.display[0]?.y).toBe(5)
	expect(lensTransitionSubscriptions(started, () => 0)).toHaveLength(1)
	const run = started.tween?.run ?? -1
	expect(advanceLensTransition(started, run + 1, 1)).toBe(started)
	const done = advanceLensTransition(started, run, 1)
	expect(done.display[0]?.y).toBe(8)
	expect(done.tween).toBeNull()
	expect(lensTransitionSubscriptions(done, () => 0)).toHaveLength(0)
})

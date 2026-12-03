import { Subscription } from '@effect/ui'
import type { ScatterDataPoint } from '@humanlayer/ui/components/charts/scatter-chart.ui'
import { Effect, Queue, Stream } from 'effect'

import { easeInOutCubic, mixPoints, projectPoints } from './scatterViews'

const TRANSITION_MS = 600

type Domain = [number, number]

/** The tween in flight: `run` names it, so a frame of a replaced tween is recognised and dropped. */
export interface LensTween {
	readonly run: number
	readonly from: ScatterDataPoint[]
	readonly to: ScatterDataPoint[]
}

/**
 * What `useLensTransition` kept in state and refs: `display` is the frame on screen, `domain` the y-domain the points
 * are expressed in, `key` the last `animationKey`.
 */
export interface LensTransitionState {
	readonly display: ScatterDataPoint[]
	readonly domain: Domain
	readonly key: string
	readonly tween: LensTween | null
	readonly runs: number
}

// `useLensTransition(points, domain, animationKey)` as a state value the owner keeps in its Model. The semantics are the
// hook's (see its doc comment in useLensTransition.ts): the axis is not tweened, the dots slide from where the viewer last
// saw them, and the same `animationKey` snaps.
//
//   Model:  lens: opaque<LensTransitionState>()          init: initLensTransition(points, domain, key)
//   update: when points, domain or key change (the effect's dependencies, by identity), and on the first view too:
//             lens: retargetLensTransition(model.lens, { points, domain, key, reduceMotion })
//           LensTransitionFrame: advanceLensTransition(model.lens, run, t)
//   subscriptions: lensTransitionSubscriptions(model.lens, ({ run, t }) => LensTransitionFrame({ run, t }))
//   reduce-motion: keep a boolean from `reducedMotionStream` in a Subscription.
//   view:   chart points are `model.lens.display`.
export const initLensTransition = (points: ScatterDataPoint[], domain: Domain, key: string): LensTransitionState => ({
	display: points,
	domain,
	key,
	tween: null,
	runs: 0,
})

// The effect body: snap when the view did not change (or motion is reduced), otherwise start a tween from the frame on screen
// projected into the new domain.
export const retargetLensTransition = (
	state: LensTransitionState,
	input: {
		readonly points: ScatterDataPoint[]
		readonly domain: Domain
		readonly key: string
		readonly reduceMotion: boolean
	},
): LensTransitionState => {
	const { points, domain, key, reduceMotion } = input
	if (state.key === key || reduceMotion) {
		return { display: points, domain, key, tween: null, runs: state.runs }
	}
	const from = projectPoints(state.display, state.domain, domain)
	const run = state.runs + 1
	return { display: state.display, domain, key, tween: { run, from, to: points }, runs: run }
}

// One animation frame: `t` runs 0 to 1 over 600 ms. A frame of a tween that was replaced or finished changes nothing.
export const advanceLensTransition = (state: LensTransitionState, run: number, t: number): LensTransitionState => {
	const { tween } = state
	if (tween === null || tween.run !== run) {
		return state
	}
	return {
		...state,
		display: mixPoints(tween.from, tween.to, easeInOutCubic(t)),
		tween: t < 1 ? tween : null,
	}
}

const frames = Stream.callback<number>(
	Effect.fnUntraced(function* (queue) {
		yield* Effect.acquireRelease(
			Effect.sync(() => {
				const start = performance.now()
				let frame = requestAnimationFrame(function tick(now: number) {
					const t = Math.min(1, (now - start) / TRANSITION_MS)
					Queue.offerUnsafe(queue, t)
					if (t < 1) {
						frame = requestAnimationFrame(tick)
					}
				})
				return () => cancelAnimationFrame(frame)
			}),
			(cancel) => Effect.sync(cancel),
		)
	}),
)

// The rAF loop of the tween in `state`, declared only while one is in flight and restarted when a new one replaces it.
export const lensTransitionSubscriptions = <Msg>(
	state: LensTransitionState,
	onFrame: (frame: { readonly run: number; readonly t: number }) => Msg,
) =>
	state.tween === null
		? []
		: [
				Subscription.make('cloud/metrics/LensTransition', [state.tween.run], ([run]) =>
					frames.pipe(Stream.map((t) => onFrame({ run, t }))),
				),
			]

// `window.matchMedia('(prefers-reduced-motion: reduce)')`, now and whenever it changes.
export const reducedMotionStream = Stream.callback<boolean>(
	Effect.fnUntraced(function* (queue) {
		yield* Effect.acquireRelease(
			Effect.sync(() => {
				if (typeof window.matchMedia !== 'function') {
					Queue.offerUnsafe(queue, false)
					return () => undefined
				}
				const query = window.matchMedia('(prefers-reduced-motion: reduce)')
				const onChange = (event: MediaQueryListEvent) => Queue.offerUnsafe(queue, event.matches)
				Queue.offerUnsafe(queue, query.matches)
				query.addEventListener('change', onChange)
				return () => query.removeEventListener('change', onChange)
			}),
			(cleanup) => Effect.sync(cleanup),
		)
	}),
)

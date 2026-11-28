import { Stream } from 'effect'

import { storeStream } from '../effect-ui/store'
import { MOBILE_BREAKPOINT } from './use-mobile'

const readIsMobile = () => window.innerWidth < MOBILE_BREAKPOINT

// `useIsMobile` as a Stream: the width check now, then after each change of the breakpoint's media query.
// Declare it in a Subscription: `Subscription.make('isMobile', isMobileStream().pipe(Stream.map(toMessage)))`.
export const isMobileStream = (): Stream.Stream<boolean> =>
  storeStream({
    subscribe: (changed) => {
      const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
      mql.addEventListener('change', changed)
      return () => mql.removeEventListener('change', changed)
    },
    read: readIsMobile,
  })

// The first value, for `init`: React's lazy initial state, `false` where there is no window.
export const readIsMobileNow = (): boolean => typeof window !== 'undefined' && readIsMobile()

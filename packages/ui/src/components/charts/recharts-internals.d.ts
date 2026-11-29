// Types for the React-free recharts modules that scatter-chart.ui.ts imports: recharts ships them as untyped ES modules.
declare module 'recharts/es6/util/scale/getNiceTickValues' {
  export const getNiceTickValues: (
    domain: readonly [number, number],
    tickCount?: number,
    allowDecimals?: boolean,
    niceTicksMode?: 'auto' | 'adaptive' | 'snap125',
  ) => number[]
  export const getTickValuesFixedDomain: (
    domain: readonly [number, number],
    tickCount: number,
    allowDecimals?: boolean,
    niceTicksMode?: 'auto' | 'adaptive' | 'snap125',
  ) => number[]
}

declare module 'recharts/es6/util/DOMUtils' {
  export const getStringSize: (
    text: string | number | undefined | null,
    style?: { fontSize?: string; letterSpacing?: string },
  ) => { width: number; height: number }
}

declare module 'recharts/es6/util/ReduceCSSCalc' {
  export function reduceCSSCalc(expression: string): string
}

declare module 'recharts/es6/cartesian/getTicks' {
  interface AxisTick {
    readonly coordinate: number
    readonly value: number
    readonly index?: number
    readonly offset?: number
  }
  export function getTicks(
    props: {
      readonly ticks: ReadonlyArray<AxisTick>
      readonly tick: boolean
      readonly viewBox: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
      readonly minTickGap: number
      readonly orientation: 'top' | 'bottom' | 'left' | 'right'
      readonly interval: 'preserveEnd'
      readonly tickFormatter?: ((value: number, index: number) => string) | undefined
    },
    fontSize?: string,
    letterSpacing?: string,
  ): Array<AxisTick & { readonly tickCoord?: number; readonly isShow?: boolean }>
}

declare module 'recharts/es6/util/tooltip/translate' {
  export function getTooltipTranslate(args: {
    readonly allowEscapeViewBox: { readonly x: boolean; readonly y: boolean }
    readonly coordinate: { readonly x: number; readonly y: number } | undefined
    readonly offsetTop: number
    readonly offsetLeft: number
    readonly position: undefined
    readonly reverseDirection: { readonly x: boolean; readonly y: boolean }
    readonly tooltipBox: { readonly width: number; readonly height: number }
    readonly useTranslate3d: boolean
    readonly viewBox: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  }): {
    readonly cssProperties: { readonly transform?: string; readonly visibility?: 'hidden' }
    readonly cssClasses: string
  }
}

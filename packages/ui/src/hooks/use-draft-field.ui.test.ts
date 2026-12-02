import { Effect, Stream } from 'effect'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { clearDraftField, draftFieldStream, writeDraftField } from './use-draft-field.ui'

// Waits for the stream to have seen `count` values: CI runners can be slow to subscribe, so a fixed tick is not enough.
const until = async (check: () => boolean) => {
  for (let tries = 0; tries < 500 && !check(); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('draftFieldStream', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
  })

  afterEach(() => {
    window.sessionStorage.clear()
  })

  test('reads the saved draft first, then follows writes and clears', async () => {
    window.sessionStorage.setItem('draft:key', JSON.stringify('hello'))
    const seen: Array<string> = []
    const done = Effect.runPromise(
      draftFieldStream('draft:key').pipe(
        Stream.take(4),
        Stream.runForEach((value) => Effect.sync(() => seen.push(value))),
      ),
    )
    // The stream keeps only the latest value of a burst, so each write waits for the previous value to arrive.
    await until(() => seen.length === 1)
    writeDraftField('draft:key', 'typed text')
    await until(() => seen.length === 2)
    writeDraftField('draft:key', '   ')
    await until(() => seen.length === 3)
    writeDraftField('draft:key', 'again')
    await done
    expect(seen).toEqual(['hello', 'typed text', '', 'again'])
  })

  test('is empty with no draft and does not seed a key', async () => {
    const seen = Effect.runPromise(draftFieldStream('draft:key').pipe(Stream.take(1), Stream.runCollect))
    expect(await seen).toEqual([''])
    expect(window.sessionStorage.getItem('draft:key')).toBeNull()
  })

  test('writes JSON under the key and clear removes it', () => {
    writeDraftField('draft:key', 'typed text')
    expect(window.sessionStorage.getItem('draft:key')).toBe(JSON.stringify('typed text'))
    clearDraftField('draft:key')
    expect(window.sessionStorage.getItem('draft:key')).toBeNull()
  })
})

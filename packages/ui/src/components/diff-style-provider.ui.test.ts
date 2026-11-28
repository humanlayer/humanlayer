import { assert, describe, it } from 'vitest'

import { diffStyleOf } from './diff-style-provider.ui'

describe('diffStyleOf', () => {
  it('reads unified without a provider, as useDiffStyle did', () => {
    assert.strictEqual(diffStyleOf(undefined), 'unified')
  })

  it('reads the provider style', () => {
    assert.strictEqual(diffStyleOf({ diffStyle: 'split' }), 'split')
  })
})

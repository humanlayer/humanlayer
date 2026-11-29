import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { ArtifactSearchBar } from '../artifact-search-bar.ui'

const SearchInput = Html.ref('ArtifactSearchBarPairDemo.input', 'input')

const OwnerMessage = UiSchema.TaggedEnum({
  UpdatedQuery: { value: Schema.String },
  ClickedPrevious: {},
  ClickedNext: {},
  ClickedClose: {},
})

// A stand-in for the hook port's owner (`UiArtifactSearch`): the same four parts, with a query it holds.
const SearchBarOwner = Html.component({
  name: 'ArtifactSearchBarPairOwner',
  props: Schema.Struct({ initialQuery: Schema.String }),
  model: Schema.Struct({ query: Schema.String, cursor: Schema.Number, closed: Schema.Boolean }),
  message: OwnerMessage,
}).make({
  init: ($) => ({ query: $.props.initialQuery, cursor: 0, closed: false }),
  update: {
    UpdatedQuery: ($, { value }) => $.evolve({ query: value }),
    ClickedPrevious: ($) => $.evolve({ cursor: (cursor) => cursor - 1 }),
    ClickedNext: ($) => $.evolve({ cursor: (cursor) => cursor + 1 }),
    ClickedClose: ($) => $.evolve({ closed: true }),
  },
  parts: (p, model) => ({
    query: model.query,
    cursor: model.cursor,
    closed: model.closed,
    queryInput: p.part('input', (b) =>
      b.ref(SearchInput).value(model.query).on('input', ({ value }) => OwnerMessage.UpdatedQuery({ value })),
    ),
    previous: p.part('button', (b) => b.on('click', OwnerMessage.ClickedPrevious())),
    next: p.part('button', (b) => b.on('click', OwnerMessage.ClickedNext())),
    close: p.part('button', (b) => b.on('click', OwnerMessage.ClickedClose())),
  }),
})

export const ArtifactSearchBarPairDemo = Html.component({
  name: 'ArtifactSearchBarPairDemo',
  props: Schema.Struct({
    query: Schema.String,
    totalMatches: Schema.Number,
    currentIndex: Schema.Number,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    SearchBarOwner(h, {
      props: { initialQuery: h.props.query },
      view: (owner) =>
        ArtifactSearchBar(h, {
          query: owner.query,
          totalMatches: h.props.totalMatches,
          currentIndex: h.props.currentIndex,
          parts: owner,
        }),
    }),
})

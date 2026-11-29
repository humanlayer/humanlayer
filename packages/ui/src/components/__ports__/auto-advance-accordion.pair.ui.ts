import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import { AutoAdvanceAccordion } from '../auto-advance-accordion.ui'

const AutoAdvanceMessage = UiSchema.TaggedEnum({
  ToggledQuestions: { enabled: Schema.Boolean },
  ToggledResearch: { enabled: Schema.Boolean },
})

export const AutoAdvanceAccordionPairDemo = Html.component({
  name: 'AutoAdvanceAccordionPairDemo',
  props: Schema.Struct({ defaultOpen: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({ questions: Schema.Boolean, research: Schema.Boolean }),
  message: AutoAdvanceMessage,
}).make({
  init: () => ({ questions: true, research: false }),
  update: {
    ToggledQuestions: ($, { enabled }) => $.evolve({ questions: enabled }),
    ToggledResearch: ($, { enabled }) => $.evolve({ research: enabled }),
  },
  view: (h, model) =>
    h.div.class('w-96 p-4').children(
      AutoAdvanceAccordion(h, {
        questionsToResearchEnabled: model.questions,
        onQuestionsToResearchChange: (enabled) => AutoAdvanceMessage.ToggledQuestions({ enabled }),
        researchToDesignEnabled: model.research,
        onResearchToDesignChange: (enabled) => AutoAdvanceMessage.ToggledResearch({ enabled }),
        defaultOpen: h.props.defaultOpen,
      }),
    ),
})

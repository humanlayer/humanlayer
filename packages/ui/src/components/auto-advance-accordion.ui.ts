import type { Html } from '@effect/ui/html'

import { cn } from '../lib/utils'
import { Accordion, AccordionContent, AccordionItem, AccordionRoot, AccordionTrigger } from './accordion.ui'
import { Label } from './label.ui'
import { Switch } from './switch.ui'

// `AutoAdvanceAccordion(h, { key?, questionsToResearchEnabled, onQuestionsToResearchChange: (enabled) => msg, researchToDesignEnabled, onResearchToDesignChange, defaultOpen?, class? })`.
// The accordion is a headless owner: give a second one under one parent its own `key`.
export const AutoAdvanceAccordion = <Msg>(
  h: Html.H<Msg>,
  input: {
    readonly key?: string | undefined
    readonly questionsToResearchEnabled: boolean
    readonly onQuestionsToResearchChange: (enabled: boolean) => NoInfer<Msg> | undefined
    readonly researchToDesignEnabled: boolean
    readonly onResearchToDesignChange: (enabled: boolean) => NoInfer<Msg> | undefined
    readonly defaultOpen?: boolean | undefined
    readonly class?: string | undefined
  },
) =>
  Accordion(h, {
    key: input.key,
    props: {
      type: 'single',
      collapsible: true,
      defaultValue: input.defaultOpen === true ? 'auto-advance' : undefined,
    },
    view: (accordion) =>
      AccordionRoot(
        accordion,
        h.div.class(cn('bg-card text-card-foreground border border-border font-mono', input.class)),
      ).children(
        AccordionItem(h, {
          value: 'auto-advance',
          class: 'border-b-0',
          children: (item) => [
            AccordionTrigger(h, item, {
              class: 'px-6 text-xs font-medium text-muted-foreground uppercase tracking-wider',
              children: ['Auto Advance'],
            }),
            AccordionContent(h, item, {
              class: 'px-6',
              children: [
                h.div.class('space-y-4 my-2').children(
                  h.div
                    .class('space-y-2')
                    .children(
                      h.div
                        .class('flex items-center justify-between gap-4')
                        .children(
                          Label(h, { class: 'text-xs font-mono' })
                            .attr('for', 'questions-to-research')
                            .children('Questions → Research'),
                          Switch(h, {
                            checked: input.questionsToResearchEnabled,
                            onCheckedChange: input.onQuestionsToResearchChange,
                          }).attr('id', 'questions-to-research'),
                        ),
                      h.p
                        .class('text-xs text-muted-foreground font-mono')
                        .children('Automatically launch research when questions session completes'),
                    ),
                  h.div
                    .class('space-y-2')
                    .children(
                      h.div
                        .class('flex items-center justify-between gap-4')
                        .children(
                          Label(h, { class: 'text-xs font-mono' })
                            .attr('for', 'research-to-design')
                            .children('Research → Design'),
                          Switch(h, {
                            checked: input.researchToDesignEnabled,
                            onCheckedChange: input.onResearchToDesignChange,
                          }).attr('id', 'research-to-design'),
                        ),
                      h.p
                        .class('text-xs text-muted-foreground font-mono')
                        .children('Automatically launch design discussion when research session completes'),
                    ),
                ),
              ],
            }),
          ],
        }),
      ),
  })

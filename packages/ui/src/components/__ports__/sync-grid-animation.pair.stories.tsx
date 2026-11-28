import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { SyncGridAnimation } from '../sync-grid-animation'
import { SyncGridAnimationPairDemo } from './sync-grid-animation.pair.ui'

const meta = { title: 'Ports/SyncGridAnimation', parameters: { layout: 'centered' } } satisfies Meta
export default meta
type Story = StoryObj<typeof meta>

const PAUSED = '[&>*]:[animation-play-state:paused]'

export const ReactAll: Story = {
  render: () => (
    <div className="flex flex-wrap items-end gap-8 p-4">
      <SyncGridAnimation variant="fill" size="xl" className={PAUSED} />
      <SyncGridAnimation variant="snake" size="xl" className={PAUSED} />
      <SyncGridAnimation variant="ring" size="xl" className={PAUSED} />
      <SyncGridAnimation variant="snake" size="xs" className={PAUSED} />
      <SyncGridAnimation variant="snake" size="sm" className={PAUSED} />
      <SyncGridAnimation variant="snake" size="md" className={PAUSED} />
      <SyncGridAnimation variant="snake" size="lg" className={PAUSED} />
      <SyncGridAnimation variant="snake" size="xl" gridSize={5} speed={200} className={`text-muted-foreground ${PAUSED}`} />
      <SyncGridAnimation variant="ring" size="xl" gridSize={4} className={PAUSED} style={{ gap: '4%' }} />
    </div>
  ),
}

export const PortAll: Story = { render: () => <Island component={SyncGridAnimationPairDemo} props={{}} /> }

/**
 * WorkflowSidebarSection.tsx
 *
 * Section component for the workflow graph sidebar.
 * Displays the WorkflowGraphLite visualization based on current form state.
 *
 * Internalizes:
 * - Auto-advance state from taskSettingsStore
 *
 * The component itself is WorkflowSidebarSection.ui.ts; this file hosts it in the React tree.
 */

import { Island } from '@humanlayer/ui/effect-ui/Island'
import type { FC } from 'react'

import { WorkflowSidebarSection as WorkflowSidebarSectionUi } from './WorkflowSidebarSection.ui'

/**
 * WorkflowSidebarSection renders the workflow graph visualization.
 * No props required - all state is obtained from stores.
 */
export const WorkflowSidebarSection: FC = () => <Island component={WorkflowSidebarSectionUi} props={{}} />

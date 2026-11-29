import type { Meta, StoryObj } from '@storybook/react'

import { Island } from '../../effect-ui/Island'
import { SingleFileDiffPanel } from '../diff-review/single-file-diff-panel'
import { useTheme } from '../theme-provider'
import { SingleFileDiffPanelDemo } from './diff-review-controls.pair.ui'

const meta: Meta = { title: 'Ports/SingleFileDiffPanel', parameters: { layout: 'centered' } }
export default meta
type Story = StoryObj

const patch = `diff --git a/src/greet.ts b/src/greet.ts
index 1111111..2222222 100644
--- a/src/greet.ts
+++ b/src/greet.ts
@@ -1,6 +1,8 @@
 export function greet(name: string) {
-  return 'Hello ' + name
+  const trimmed = name.trim()
+  return \`Hello \${trimmed}\`
 }

 export function shout(name: string) {
-  return greet(name).toUpperCase()
+  return greet(name).toUpperCase() + '!'
 }
+
+export const DEFAULT_NAME = 'world'
`

const frame = (children: React.ReactNode) => <div className="flex h-[360px] w-[720px] flex-col border">{children}</div>

function PortPanel(props: { fileName?: string; patch?: string; binary?: boolean; loading?: boolean }) {
  const { theme } = useTheme()
  return <Island component={SingleFileDiffPanelDemo} props={{ theme, diffStyle: 'unified', ...props, fileName: props.fileName ?? 'src/greet.ts' }} />
}

export const ReactPatch: Story = { render: () => frame(<SingleFileDiffPanel fileName="src/greet.ts" patch={patch} />) }
export const PortPatch: Story = { render: () => <PortPanel patch={patch} /> }
export const ReactLoading: Story = { render: () => frame(<SingleFileDiffPanel fileName="src/greet.ts" loading />) }
export const PortLoading: Story = { render: () => <PortPanel loading /> }
export const ReactBinary: Story = { render: () => frame(<SingleFileDiffPanel fileName="logo.png" binary />) }
export const PortBinary: Story = { render: () => <PortPanel fileName="logo.png" binary /> }

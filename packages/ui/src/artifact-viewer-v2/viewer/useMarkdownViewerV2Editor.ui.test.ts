import { Effect, Fiber, Stream } from 'effect'
import { afterEach, expect, it } from 'vitest'

import { createMarkdownViewerV2Editor, markdownViewerV2EditorStream } from './useMarkdownViewerV2Editor.ui'

const SOURCE = '---\ntitle: Plan\ntags: [a, b]\n---\n\n- [x] Done item\n- [ ] Open item\n\n```ts\nconst x = 1\n```\n\nPlain text.\n'

const settle = async (check: () => boolean) => {
  for (let tries = 0; tries < 50 && !check(); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const hosts: HTMLElement[] = []
afterEach(() => {
  for (const host of hosts.splice(0)) {
    host.remove()
  }
})

it('draws the node views with the ported components and keeps ProseMirror content inside them', async () => {
  const editor = createMarkdownViewerV2Editor({ content: SOURCE })
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)
  host.append(...editor.view.dom.parentNode!.childNodes)
  editor.setOptions({ element: host })
  editor.createNodeViews()
  await settle(
    () =>
      host.querySelector('[data-node-view-content] [data-node-view-content-react]') !== null &&
      host.querySelector('.node-frontmatter [data-node-view-wrapper] button') !== null,
  )

  const code = host.querySelector('.node-codeBlock')
  expect(code?.querySelector('[data-node-view-wrapper].code-block')).not.toBeNull()
  expect(code?.querySelector('pre > code[data-node-view-content] > [data-node-view-content-react]')?.textContent).toBe(
    'const x = 1',
  )
  const items = host.querySelectorAll('.node-taskItem > li[data-type="taskItem"]')
  expect(items).toHaveLength(2)
  expect(items[0]?.getAttribute('data-checked')).toBe('true')
  expect(items[1]?.getAttribute('data-checked')).toBe('false')
  expect(items[1]?.querySelector('[data-node-view-content] [data-node-view-content-react]')?.textContent).toBe('Open item')
  expect(host.querySelector('.node-frontmatter [data-node-view-wrapper]')?.textContent).toContain('frontmatter')
  editor.destroy()
})

it('emits one editor from the stream and destroys it when the stream stops', () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const emitted: Array<ReturnType<typeof createMarkdownViewerV2Editor>> = []
      const fiber = yield* Stream.runForEach(markdownViewerV2EditorStream({ content: SOURCE }), (editor) =>
        Effect.sync(() => {
          emitted.push(editor)
        }),
      ).pipe(Effect.forkChild)
      // Building the editor takes longer than a fixed wait on a slow CI runner: wait for it.
      for (let tries = 0; tries < 200 && emitted.length === 0; tries++) {
        yield* Effect.sleep('10 millis')
      }
      expect(emitted).toHaveLength(1)
      expect(emitted[0]?.isDestroyed).toBe(false)
      yield* Fiber.interrupt(fiber)
      expect(emitted[0]?.isDestroyed).toBe(true)
    }),
  ))

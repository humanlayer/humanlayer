import { diffComment } from '../../../storybook/diff-review/fixtures'
import { projectDiffComments, type ProjectableDiffComment } from '../../lib/diff-review/project-diff-comments'
import type { CodeViewStackComparison, CodeViewStackFile } from '../diff-review/code-view-stack'

const alphaLines = Array.from({ length: 40 }, (_, index) => `export const line${index + 1} = ${index + 1}`)

export const pairComparisons: CodeViewStackComparison[] = [
  {
    fileId: 'alpha',
    oldFile: { name: 'src/alpha.ts', contents: `${alphaLines.join('\n')}\n`, cacheKey: 'alpha:old' },
    newFile: {
      name: 'src/alpha.ts',
      contents: `${alphaLines.map((line, index) => (index === 19 ? 'export const line20 = 200\nexport const beta = 3' : line)).join('\n')}\n`,
      cacheKey: 'alpha:new',
    },
  },
  {
    fileId: 'bravo',
    oldFile: { name: 'src/bravo.ts', contents: 'export const old = true\nexport const stale = true\n', cacheKey: 'bravo:old' },
    newFile: { name: 'src/bravo.ts', contents: 'export const current = true\n', cacheKey: 'bravo:new' },
  },
]

export const pairFiles: CodeViewStackFile[] = [
  {
    id: 'alpha',
    repoId: 'riptide-ui',
    path: 'src/alpha.ts',
    changeType: 'modified',
    additions: 2,
    deletions: 1,
    binary: false,
    generated: false,
    versionId: 'alpha:new',
  },
  {
    id: 'bravo',
    repoId: 'riptide-api',
    path: 'src/bravo.ts',
    changeType: 'modified',
    additions: 1,
    deletions: 2,
    binary: false,
    generated: false,
    versionId: 'bravo:new',
  },
]

export const pairTaskId = '00000000-0000-7000-8000-000000000020'

const [alphaFile] = pairFiles

const pairComments: ProjectableDiffComment[] = alphaFile
  ? [
      {
        ...diffComment('00000000-0000-7000-8000-000000000101', {
          content_text: 'Why drop the old value?',
          anchor_json: {
            v: 1,
            repoId: alphaFile.repoId,
            path: alphaFile.path,
            patchHash: alphaFile.versionId ?? '',
            start: { side: 'new', line: 21 },
            end: { side: 'new', line: 21 },
          },
        }),
        author: { email: 'kyle@example.com', firstName: 'Kyle', lastName: 'Mistele' },
      },
    ]
  : []

export const pairProjectedComments = () =>
  projectDiffComments({ comments: pairComments, files: pairFiles, comparisons: pairComparisons })

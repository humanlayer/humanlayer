# claude-sdk-learning-tests

Learning tests for `@anthropic-ai/claude-agent-sdk`. Each test runs the real SDK against the real API and asserts what the SDK actually does, so we stop guessing. Use them before building on an SDK feature, and rerun them when bumping the SDK version.

Keep the SDK version here pinned to the same version as `apps/riptide-daemon/package.json`.

## Running

```
bun run test:learning                                              # all of them
bun run test:learning -- src/test/learning/claude-sdk-sessions.test.ts  # one file
```

These tests call the API and cost money. They need Claude credentials (`ANTHROPIC_API_KEY` or a logged-in `claude`). They are NOT part of `bun run test` or CI on purpose: there is no `test` script in this package.

## Examples

* `claude-sdk-sessions.test.ts` - simplest shape: one `query()`, read `session_id` off the stream.
* `claude-sdk-structured-output.test.ts` - Zod schema to `outputFormat`, then `resume` the same session without a schema.
* `claude-sdk-abort-signal.test.ts` - concurrency: drive the stream in the background, block inside `canUseTool`, then call `query.interrupt()` or `abortController.abort()` and record what the per-tool `signal` does.

## Writing a new learning test

1. One file per topic: `src/test/learning/claude-sdk-<topic>.test.ts`.
2. Start the file with a doc comment titled `Learning Test: <topic>` and a `Key findings:` list. Update the list once the test passes, since it is the point of the file.
3. Copy the setup from an existing test:
   * delete `CLAUDECODE` and `CLAUDE_CODE_ENTRYPOINT` from `process.env` at the top of the file. If they are set (as they are when an agent runs the test from inside Claude Code), the spawned `claude` subprocess exits with code 1.
   * make a temp dir in `beforeAll` with `mkdtemp`, pass it as `cwd`, and remove it in `afterAll`.
4. Keep runs cheap: `model: 'haiku'`, a low `maxTurns`, and `allowedTools: []` unless the test needs tools.
5. Assert on what you observed, including surprising results (for example "signal does NOT fire on abortController.abort()"). A test that pins down a surprise is the most useful kind.
6. `console.log` one line per test with the observed values, so a run shows the evidence.
7. Run `bun run typecheck` and `bun run test:learning -- <file>` before you finish.

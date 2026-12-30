# Agent Shadow Brain 7.31.0-rc.1

## Keep the decisions that matter across handoffs

A handoff can now carry a small set of named decisions through later saves and restores. For example, a receipt agent can look up the currency unit chosen in an earlier checkout session without asking the first agent to repeat it.

- Keep up to eight decisions per project, task and session. Add them with `--pin key=value`.
- Inspect current values, source IDs, agent labels, permissions and watched files with `--pins --json`.
- Use the current revision with `--expect` to correct or retire a decision using `--replace-pin` or `--drop-pin`. A conflict cancels the entire write.
- Request a handoff. All active pins, the next action and mandatory rules must fit. If they exceed the local budget, inspect `required` in the JSON output.
- Recheck the original files before reusing a decision. Each inherited source must still be current. MCP applies access and age policy separately to each source.

## Try the source build

Use Node.js 22.13+ in the 22.x line, 24.x or 26+ with SQLite and FTS5. Run these commands in a fresh clone.

~~~sh
npm ci --ignore-scripts
npm run build
node dist/cli.js project checkpoint --demo
npm run test:checkpoint
npm run test:pack
~~~

The demo creates its own disposable checkout. The [pin guide](../checkpoint-pins.md) includes a complete two-agent example and a correction. See [client setup](../checkpoint-clients.md) for VS Code and other MCP hosts.

## Upgrade notes

The first pin edit creates the SQLite table on demand. Back up your project data and upgrade all readers before using pins. Earlier clients cannot enforce them. The ledger survives historical checkpoint restores. Replacing a pin leaves independently saved rules and notes unchanged. Review them using [checkpoint operations](../checkpoint-operations.md).

Storage is local plaintext. Only save information appropriate for this project. The token estimate applies to the brief. Clients may add wrapper or tool metadata. Pins do not expand the model's context window.

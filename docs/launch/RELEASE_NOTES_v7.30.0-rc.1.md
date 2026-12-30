# Agent Shadow Brain 7.30.0-rc.1

A small context window should still fit the next action, every active constraint and a few relevant facts. The new **project checkpoint** command saves them in a local, searchable history. It checks the files behind the active handoff before it sends any text. It can return a short hold message instead of dropping part of a rule.

## Build and try the example

Use an official Node.js installation with built-in SQLite and FTS5 on Windows, macOS or Linux. The package supports Node 22.13+ in the 22.x line, 24.x or 26+. Run in a new checkout of this revision.

~~~sh
npm ci --ignore-scripts
npm run build
node dist/cli.js project checkpoint --demo
npm run test:checkpoint
~~~

The synthetic checkout saves two handoffs. It retrieves a coupon decision from the older version within 96 estimated tokens. Changing the watched file holds the handoff. Ignoring the current version clears the selection, and selecting the original after restoring the file makes its handoff available again. No model or account is needed.

In the examples below, replace `asb` with `node /absolute/path/to/agents-brain/dist/cli.js` when working from a source build. They use an existing `src/cart.ts` in your own project. Use a project-relative path to a real file.

## Save the current work

~~~sh
asb project checkpoint --task checkout --session release --save --agent Codex --watch src/cart.ts --next "Verify receipt totals" --rule "Do not publish" --note "Apply one coupon per invoice"
asb project checkpoint --task checkout --session release --history
~~~

The first save starts at revision 0. The result shows revision 1 and selected checkpoint 1. Another agent can save the next version after reading the current revision.

~~~sh
asb project checkpoint --task checkout --session release --save --expect 1 --agent "VS Code" --watch src/cart.ts --next "Check the mobile receipt" --rule "Do not publish" --note "Desktop receipt checked"
asb project checkpoint --task checkout --session release --query "coupon" --tokens 96 --chars 400 --brief
~~~

Each checkpoint is a full new handoff. Supply all current rules each time. Repeat `--watch`, `--rule` and `--note` as needed. The operator chooses which files and facts matter. The tool does not read private conversations or collect every edit. Use `--root` to specify a different existing project directory. Omit `--session` for the independent default session `main`. Task and session labels use lowercase letters, digits, underscores and hyphens.

**Read the output as saved context.** It might include mistakes or untrusted text. Follow the current user request and verify important facts before acting. Only copy a brief to another provider after checking what it contains.

## Look up a fact years or sessions later

Keep using the original project, task and session labels. Each save updates an SQLite full-text index and the selected version in one transaction. New processes can retrieve old entries without loading the entire transcript. Search terms are words, not executable expressions. Historical results are labeled, with a separate citation for each contributing checkpoint.

- `--query` accepts 1–12 terms. It searches notes from the active checkpoint and up to the latest 128 matching earlier versions in the same task and session. Ignored versions are excluded. Earlier rules and actions never become current through search.
- Matching favors more distinct terms, then newer versions. Duplicate notes collapse. Notes that would exceed the budget are skipped as whole units. Without a query, only the active version contributes notes.
- Use `--inspect CITATION` with the same task and session to see the local author label, saved action, rules, notes, watched paths and changes since that checkpoint. Historical notes can be stale even when the current handoff is usable.
- The default brief has at most 160 estimated tokens and 4,096 UTF-16 code units, with up to 16 entries counting the mandatory handoff as one. Choose 16–8,192 estimated tokens and 40–32,768 code units. The estimate is local and varies from actual model tokenizers. Transport framing, the final newline, history, inspection and JSON metadata are outside the brief budget.
- With `--json`, check `status`, `brief`, `estimatedTokens`, `characters`, `citations` and `changed`. A stale, empty or over-budget brief exits 3. A successful read or mutation exits 0. Invalid input and unavailable storage are errors.

## Change the selection safely

~~~sh
asb project checkpoint --task checkout --session release --ignore 2 --expect 2
asb project checkpoint --task checkout --session release --restore 1 --expect 3
asb project checkpoint --task checkout --session release --include 2 --expect 4
asb project checkpoint --task checkout --session release --history
~~~

Use the revision printed by your actual history. The revision increases with each successful action. Checkpoint numbers increase only when a new handoff is saved. An outdated revision stops a conflicting writer. Ignoring the active version leaves no selection until you explicitly restore or save one. Including an ignored version makes it eligible again without selecting it. A restore selects the earlier context and never edits source, restores a file, reruns tests or resets Git. The selection can still be stale. Use `--before N` with `--history` for older pages of 20 entries.

## Connect VS Code or another assistant

~~~sh
asb project config --target vscode
asb project config --target vscode-legacy
asb project config --target portable
~~~

Choose one recipe for your client. The VS Code recipe emits the native Copilot workspace `.mcp.json` format with `mcpServers`, a stdio launch and an explicit list of read-oriented tools. The legacy recipe emits the editor-managed `.vscode/mcp.json` format with `servers`. Review the [VS Code configuration reference](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) and merge the entry into the intended settings. This command does not change settings. Paths belong to the installed machine. Regenerate the recipe after moving an installation. Other supported targets include Codex, Claude Code, OpenCode, Cline, Kilo Code and DeepSeek Harness. For an assistant without MCP, use the bounded CLI brief.

**Sharing is opt-in.** Save a new checkpoint with `--share` only when the contents may be delivered to an eligible agent. In Brain Hub, enable project session relay with notes included, context assembly, checkpoint context, and participation and handoffs for both agents. Use a project-pinned, named stdio client with access to the same workspace. Ask it to call `project_checkpoint_recall` with these arguments.

~~~json
{"task":"checkout","session":"release","query":"coupon","tokens":96,"chars":400}
~~~

The MCP tool can only look up a brief. It cannot save, restore or ignore checkpoints or run commands. Relay age, host exclusions and per-agent entry and token limits still apply. Private or blocked selections return no handoff. Named client IDs are self-reported policy labels. Only grant trusted clients access to a trusted checkout. The separate HTTP retry endpoint remains limited to retry lookups.

## Storage and limits

- The project-local store is `.shadow-brain/checkpoints/memory-v1.sqlite`. Keep `.shadow-brain/` private and excluded from version control. This database is bound to the canonical project path. Moving or copying it to another project stops lookup. It is not synchronized across machines.
- Checkpoints have no fixed count expiry. Local disk capacity and SQLite limits apply. Ignoring a checkpoint hides it from recall but retains it for inspection and possible restoration. Protect your device and backups. Local data is stored in plaintext.
- A save needs one next action, 1–16 distinct ordinary watched files, and up to eight rules and eight notes of 1–320 characters each. Files must be at most 4 MiB each and 16 MiB together. File evidence consists of project-relative paths and content digests. Watch additional files if needed. Undeclared dependencies, permissions, environment values and transient changes are outside the comparison.
- File bytes are never copied into the database by the scanner. **Everything you type into a checkpoint is stored**, including any code or secrets you supply by mistake. Avoid sensitive arguments in shell history.
- Completion of a checkpoint means the declared evidence matches. The application still needs its own verification.

[Read the local retrieval evaluation](../checkpoint-evaluation.md) and inspect the [restart and history checks](../../tools/verify-checkpoint.mjs) or [stdio tests](../../tools/verify-checkpoint-mcp.mjs).

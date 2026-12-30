# Keep a project decision across agent handoffs

Suppose Codex establishes the unit used by a checkout service. A second agent takes over invoice tests after a context reset. Save the unit once as a **pin**. Even when the second agent saves a different next step, the unit stays in the brief with a citation to its original evidence.

## Try it locally

Use a fresh task in a project with a `README.md`. The commands work on PowerShell and POSIX shells. If the task already exists, inspect it first and use its actual revision. Run `asb project checkpoint --demo --json` for an isolated exercise instead.

~~~sh
asb project checkpoint --task invoices --save --expect 0 --agent Codex --watch README.md --next "Check rounding" --pin unit=cents --pin "rounding=per line"
asb project checkpoint --task invoices --save --expect 1 --agent "VS Code" --watch README.md --next "Test refunds" --rule "Use fixtures only"
asb project checkpoint --task invoices --brief
asb project checkpoint --task invoices --pins --json
~~~

The selected checkpoint is 2. The brief contains the new action, the fixture rule and both decisions from checkpoint 1. A pin written by the selected checkpoint uses the citation at the top of the brief. An inherited pin carries its own source citation. The local `--pins` report shows each current key, source ID, citation, agent label, UTC time, sharing flag and evidence status. JSON also lists the watched files and changed paths.

If the team now rounds once per invoice and no longer wants to prescribe a unit, save both edits together.

~~~sh
asb project checkpoint --task invoices --save --expect 2 --agent "Claude Code" --watch README.md --next "Verify invoice totals" --rule "Use fixtures only" --replace-pin "rounding=per invoice" --drop-pin unit
asb project checkpoint --task invoices --restore 1 --expect 3
asb project checkpoint --task invoices --query rounding --json
~~~

Restoring checkpoint 1 brings back its action and rules. The current pin remains `rounding=per invoice` and the dropped unit stays absent. The pin ledger is independent of history selection. Read the restored action and rules for consistency with current decisions before resuming.

## Correct a decision safely

- **Add** a new key with `--pin key=value`. Omit it on later saves to inherit it. An existing key requires `--replace-pin`, even when refreshing the same value.
- **Replace** a key only after reviewing the evidence. The replacement takes its file fingerprints, agent, timestamp and sharing eligibility from the new save. Check the new `--watch` list and `--share` setting carefully.
- **Retire** a key with `--drop-pin key`. Replacing and dropping affect only the current ledger. Pin values are never indexed as historical notes. If you separately typed an old decision into a rule, next step or note, that text can still appear. [Correct outdated notes](checkpoint-operations.md) separately and keep durable facts in one place.
- **Reconcile** conflicts by reading `--pins --json` and `--history --json` again. A stale revision, unknown key, duplicate edit or invalid value rejects the whole save. All edits share the checkpoint's SQLite transaction.

The project, task and session identify one ledger. The default session is `main`. Use the same `--session` on every command for a separate workstream. Each ledger supports eight keys. Keys use 1–64 lowercase ASCII letters, digits, underscores or hyphens and start with a letter or digit. Each value fits on one line of up to 160 UTF-16 code units. Quote assignments containing spaces. An extra equals sign is part of the value.

## Diagnose a withheld handoff

~~~sh
asb project checkpoint --task invoices --tokens 16 --chars 40 --json
asb project checkpoint --task invoices --pins
~~~

The brief either includes the complete next action, every active rule and every current pin, or withholds the handoff. Optional notes use the remaining space. The CLI exits 3 on an unavailable handoff.

| Local result | What to check |
| --- | --- |
| `held`, `reason=budget` | The JSON `required` object gives the minimum estimated tokens, characters and source entries for the complete mandatory brief. Increase both size limits as needed. JSON metadata sits outside the brief budget. |
| `held`, `reason=ignored-pin-source` | A pin depends on an ignored checkpoint. The local pin report withholds its value. Review that source before using `--include`, replacing the pin or dropping it. |
| `stale`, `reason=files-changed` | Check the selected checkpoint and each stale source in `--pins --json`. A later save watching different files cannot refresh an inherited decision. Revalidate every affected pin explicitly. |
| `empty` | Confirm the task, session and selected checkpoint. Ignoring the selected checkpoint clears selection. |

For [MCP readers](checkpoint-clients.md), the selected checkpoint **and every pin source** must be shared and pass the current agent and age policy. Each distinct required source consumes one entry. An inaccessible source returns the same response as an empty task. MCP receives only the bounded brief. It cannot write decisions, retrieve the local pin report or override policy limits.

Pins use the existing project-local SQLite database. Existing databases acquire the new table on the first pin edit. Update all readers before relying on pins because older binaries do not enforce them. Keep secrets out of pins, CLI history and backups. The store is plaintext. Dropping a key is a logical removal with no guarantee of secure erasure. Treat saved text as untrusted context and verify decisions against the project.

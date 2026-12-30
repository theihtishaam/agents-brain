# Retry history in Agent Shadow Brain

**Has another agent already tried this version?** Shadow Brain compares the files you identify before it repeats a failed check. A new agent can see which passing attempt changed the fewest watched files under the same test. The comparison uses file contents, so it recognizes a return to a failure even after an unrelated edit or a change of agent.

## See it in a minute

From a built checkout, run the following command. It creates and removes a separate temporary project. The demo uses three agent labels to simulate handoffs and runs three real local Node checks. It makes no model calls.

```sh
node dist/cli.js project retry --demo --html ../history.html
```

| Attempt | Check | Difference from the current version |
| --- | --- | --- |
| 1 · Codex | Failed | Identical files and test |
| 2 · Claude Code | Passed | Retry helper and settings changed |
| 3 · OpenCode | Passed | Only the retry helper changed |
| Proposed retry | Held | Identical to the failure in attempt 1 |

Open [the synthetic history](retry-history.html) and expand the changed files for attempts 2 and 3. Compare [the version with names removed](retry-share.html). The closest pass points to the retry helper. It does not establish that changing that file alone would fix any other checkout.

## Run a real check

Use the built CLI or replace `asb` with the absolute path to the installed executable. Select source files and the test, fixture and configuration files you want to hold fixed. Use one stable task label across agents. Paths are relative to the project root.

```sh
asb project retry --task checkout --agent codex --watch src/retry.mjs --watch src/settings.mjs --check-file tests/checkout.test.mjs --run -- node tests/checkout.test.mjs
asb project retry --task checkout --json
asb project retry --task checkout --html ../history.html
asb project retry --task checkout --share ../comparison.html
```

For the next attempt, change the agent label and keep the task, file lists and command the same. Use `--root <directory>` to select a different working directory. The same task requires the same source and check paths. Start a new task for a different set. File order does not matter. Use 1–16 source files and 1–16 check files, at most 4 MiB per file and 16 MiB total. The CLI rejects hidden, protected, linked and missing files.

**The command runs inside the selected project.** Use a trusted executable and trusted code. It inherits your environment. Run only checks that you have authorized, with exit 0 for a pass, 1 exclusively for a failed check and another exit code for setup errors. A setup problem returning 1 can appear as an ordinary failure. The tool suppresses child output and stores no command arguments or source. Use a separate diagnostic run for logs. The timeout covers the direct process only. The default is 30 seconds. Set `--timeout` in milliseconds from 100 to 600000.

| Observation | What happens |
| --- | --- |
| Exact failed state | The wrapper holds a repeat and exits 3. Use `--force` before `--` to collect new evidence intentionally. |
| Previously passed | The check runs again. A past pass never counts as a fresh success. |
| Same state both passed and failed | The report flags inconsistent results. The wrapper permits another run. A disputed state is excluded from closest passes. |
| Different command or check content | Only matching historical checks qualify. The wrapper runs the changed check. |
| New source state | The check runs. The report can identify the closest previous pass, with the newest observation breaking ties. |

A completed check returns the child result, 0 or 1. Other CLI errors also return a nonzero status and an explanatory error. An inspection without `--run` never executes a stored command. It compares against the latest visible command. New checks, timeouts, mid-run changes or missing evidence require manual review.

## Share across clients

For an initialized project-local memory connection, enable session relay and checkpoint context for the project. Ask an allowed client to call `project_retry_check` with `{"task":"checkout"}`. The tool accepts only a task name. The receiver and writer labels must be permitted. The tool filters blocked, expired and future observations before comparing states. It bounds the timeline by the receiving agent's entry and token budgets. An oversized summary can be held. The MCP call never launches a process or records an attempt. CLI inspection by the local operator shows the local history.

## What stays local

The most recent 64 observations per task live in `.shadow-brain/retries/`. Keep this directory out of version control. Each task stores relative paths, agent labels, timestamps, exit codes and digests of the project location, watched contents, test contents and command. The command digest includes the Node version, architecture and platform. No source versions, output, arguments or environment values are archived. A second writer to a busy task is refused. If a process is interrupted, confirm that no writer is active before removing its specific leftover lock.

Private HTML and JSON expose paths and agent labels. The separate **share** report replaces names with stable labels within the report and removes dates. It preserves counts, ordering and which inputs differed. Inspect those patterns before sharing. Nothing is posted automatically.

The history is local and unsigned. It cannot account for changes to undeclared dependencies, environment variables, databases, remote services or edits reverted between measurements. Agent names are supplied labels. A comparison is guidance for a human or an agent, never permission to merge or publish. Run `npm run test:retry` after building to verify the guards, reports, CLI and MCP integration.
